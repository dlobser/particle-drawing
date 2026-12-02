/**
 * Tween editing, as pure edits of a document (no editor state): run them inside a TimelineCommand
 * (`exec` in frames/ops.ts) so each is one undo step. Tested in model.test.ts.
 */
import { mat4 } from 'gl-matrix';
import { newId, type Drawing, type Id, type Layer, type PDDocument, type Stroke } from '../../core';
import {
  blendTwo, pairByCost, pairByOrder, readMorph, readTween, resolvePairs, segmentPairs, shapeSamples, tweenKeys, tweenSegmentAt,
  type LookMode, type MissingMode, type MorphTarget, type PairEntry, type TweenData, type TweenSegmentData,
} from '../../core/tween';
import { curveFromPoints } from '../../core/tween/blend';
import type { Curve1D } from '../../curves/curve1d';
import { evaluateCurve1D, resolveSlopes } from '../../curves/curve1d';
import type { TweenKeyType } from '../../curves/tweenTiming';
import type { Vec3 } from '../../curves/vec3';
import { evaluateScene } from '../../engine/evaluate';
import '../../engine/tween/expand';
import { sceneTweenContext } from '../../engine/tween/expand';
import { ensureDrawingAt, end } from '../frames/timeline';

const layerOf = (doc: PDDocument, id: Id) => doc.layers.find((l) => l.id === id);

export function tweenOf(layer: Layer): TweenData {
  let t = readTween(layer);
  if (!t) layer.tween = t = { enabled: false };
  return t;
}

/** Establish pairs by drawing order (by id) for segments that have none yet. */
export function establishPairs(doc: PDDocument, layer: Layer): void {
  const t = tweenOf(layer);
  const keys = tweenKeys(layer);
  const exists = new Set(doc.strokes.map((s) => s.id));
  t.pairs ??= {};
  for (let i = 0; i < keys.length - 1; i++) {
    if (t.pairs[keys[i].id]?.length) continue;
    t.pairs[keys[i].id] = pairByOrder(keys[i].strokes.filter((id) => exists.has(id)), keys[i + 1].strokes.filter((id) => exists.has(id)));
  }
}

/**
 * Turn the tween on for a layer. With a frame range, segments outside it are switched off (so only the
 * selected key drawings are inbetweened).
 */
export function enableTween(doc: PDDocument, layerId: Id, range?: { from: number; to: number }): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  const t = tweenOf(layer);
  t.enabled = true;
  if (range) {
    const keys = tweenKeys(layer);
    t.segments ??= {};
    for (let i = 0; i < keys.length - 1; i++) {
      const inside = keys[i + 1].start > range.from && keys[i].start < range.to;
      const seg = (t.segments[keys[i].id] ??= {});
      if (inside) delete seg.off;
      else seg.off = true;
    }
  }
  establishPairs(doc, layer);
}

export function disableTween(doc: PDDocument, layerId: Id): void {
  const layer = layerOf(doc, layerId);
  if (layer && readTween(layer)) tweenOf(layer).enabled = false;
}

/** Remove the tween: key drawings stay as ordinary drawings, all tween settings go. */
export function removeTween(doc: PDDocument, layerId: Id): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  delete layer.tween;
  for (const d of layer.drawings) delete d.tweenBaked;
}

export type KeySide = 'both' | 'in' | 'out';

export function setKeyType(doc: PDDocument, layerId: Id, drawingId: Id, type: TweenKeyType, side: KeySide = 'both'): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  const t = tweenOf(layer);
  t.keys ??= {};
  const k = (t.keys[drawingId] ??= {});
  if (side !== 'out') k.in = type;
  if (side !== 'in') k.out = type;
}

export function setKeySpeed(doc: PDDocument, layerId: Id, drawingId: Id, side: 'in' | 'out', speed: number): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  const t = tweenOf(layer);
  t.keys ??= {};
  const k = (t.keys[drawingId] ??= {});
  if (side === 'in') {
    k.in = 'custom';
    k.inSpeed = speed;
  } else {
    k.out = 'custom';
    k.outSpeed = speed;
  }
}

export const KEY_CYCLE: TweenKeyType[] = ['smooth', 'linear', 'flat', 'hold'];

export function nextKeyType(cur: TweenKeyType | undefined): TweenKeyType {
  const i = KEY_CYCLE.indexOf(cur ?? 'smooth');
  return KEY_CYCLE[(i + 1) % KEY_CYCLE.length];
}

export function setSegment(doc: PDDocument, layerId: Id, drawingId: Id, patch: Partial<TweenSegmentData>): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  const t = tweenOf(layer);
  t.segments ??= {};
  const seg = (t.segments[drawingId] ??= {});
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === null) delete (seg as Record<string, unknown>)[k];
    else (seg as Record<string, unknown>)[k] = v;
  }
}

export function setTweenOption(doc: PDDocument, layerId: Id, patch: { missing?: MissingMode; step?: number; matchCorners?: boolean; lookMode?: LookMode }): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  Object.assign(tweenOf(layer), patch);
}

export function setPairs(doc: PDDocument, layerId: Id, drawingId: Id, entries: PairEntry[]): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  const t = tweenOf(layer);
  t.pairs ??= {};
  t.pairs[drawingId] = entries;
}

/** Key drawing at or before a frame and the next one (the segment the frame belongs to, or starts). */
export function segmentFor(layer: Layer, frame: number): { index: number; k1: Drawing; k2: Drawing } | null {
  const keys = tweenKeys(layer);
  for (let i = 0; i < keys.length - 1; i++) if (frame >= keys[i].start && frame < keys[i + 1].start) return { index: i, k1: keys[i], k2: keys[i + 1] };
  return null;
}

// ------------------------------------------------------------------ pairing strategies

function strokeMap(doc: PDDocument) {
  return new Map(doc.strokes.map((s) => [s.id, s]));
}

function centroid(s: Stroke): Vec3 {
  const pts = shapeSamples(s.curve).samples.pts;
  const c: Vec3 = [0, 0, 0];
  for (const p of pts) {
    c[0] += p[0] / pts.length;
    c[1] += p[1] / pts.length;
    c[2] += p[2] / pts.length;
  }
  return c;
}

export type PairStrategy = 'order' | 'nearest' | 'shape';

/** Re-pair a segment: by drawing order, nearest centroid, or similar length + shape. */
export function repair(doc: PDDocument, layerId: Id, drawingId: Id, how: PairStrategy): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  const keys = tweenKeys(layer);
  const i = keys.findIndex((k) => k.id === drawingId);
  if (i < 0 || i >= keys.length - 1) return;
  const all = strokeMap(doc);
  const A = keys[i].strokes.filter((id) => all.has(id));
  const B = keys[i + 1].strokes.filter((id) => all.has(id));
  let entries: PairEntry[];
  if (how === 'order') entries = pairByOrder(A, B);
  else if (how === 'nearest') {
    entries = pairByCost(A, B, (a, b) => {
      const p = centroid(all.get(a)!), q = centroid(all.get(b)!);
      return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    });
  } else {
    entries = pairByCost(A, B, (a, b) => {
      const sa = all.get(a)!, sb = all.get(b)!;
      const la = shapeSamples(sa.curve).samples.length, lb = shapeSamples(sb.curve).samples.length;
      const lenCost = Math.abs(Math.log((la + 1) / (lb + 1)));
      const closedCost = sa.curve.closed === sb.curve.closed ? 0 : 1;
      // outline difference after centring (16 samples along both)
      const ca = centroid(sa), cb = centroid(sb);
      const pa = shapeSamples(sa.curve).samples.pts, pb = shapeSamples(sb.curve).samples.pts;
      let d = 0;
      for (let k = 0; k < 16; k++) {
        const x = pa[Math.round((k / 15) * (pa.length - 1))], y = pb[Math.round((k / 15) * (pb.length - 1))];
        d += Math.hypot(x[0] - ca[0] - y[0] + cb[0], x[1] - ca[1] - y[1] + cb[1]);
      }
      return lenCost * 4 + closedCost * 4 + d / 16 / Math.max(1, (la + lb) / 2);
    });
  }
  setPairs(doc, layerId, drawingId, entries);
}

/** Current resolved pairs of a segment (with stroke ids that exist). */
export function currentPairs(doc: PDDocument, layer: Layer, drawingId: Id) {
  const t = readTween(layer) ?? { enabled: false };
  const keys = tweenKeys(layer);
  const i = keys.findIndex((k) => k.id === drawingId);
  if (i < 0 || i >= keys.length - 1) return [];
  const all = strokeMap(doc);
  return segmentPairs(t, keys, i, { stroke: (id) => all.get(id) });
}

// ------------------------------------------------------------------ in-betweens -> real strokes

/** The computed in-between strokes of a layer at a frame, as new document strokes (fresh ids). */
export function inbetweenStrokes(doc: PDDocument, layerId: Id, frame: number): { strokes: Stroke[]; sources: { a: Id | null; b: Id | null }[] } {
  const scene = evaluateScene(doc, frame);
  const li = doc.layers.findIndex((l) => l.id === layerId);
  const strokes: Stroke[] = [];
  const sources: { a: Id | null; b: Id | null }[] = [];
  for (const es of scene.strokes) {
    if (es.layerIndex !== li) continue;
    const info = es.stroke.__tween as { a: Id | null; b: Id | null } | undefined;
    if (!info || es.stroke.__echo) continue;
    strokes.push(realStroke(es.stroke));
    sources.push({ a: info.a, b: info.b });
  }
  return { strokes, sources };
}

/** A computed stroke made permanent: fresh id, computed-only fields dropped. */
export function realStroke(s: Stroke): Stroke {
  const out = JSON.parse(JSON.stringify({ ...s, __tween: undefined, __bakeKey: undefined, __echo: undefined })) as Stroke;
  out.id = newId('k');
  return out;
}

/**
 * Make a key from the in-between at `frame`: the computed strokes become a real drawing there (splitting
 * the segment). Pairs on both sides are set so each new stroke continues the stroke it came from.
 * Returns the new drawing (or null when the frame is not inside an active segment).
 */
export function makeKeyFromInbetween(doc: PDDocument, layerId: Id, frame: number): Drawing | null {
  const layer = layerOf(doc, layerId);
  if (!layer) return null;
  const seg = tweenSegmentAt(layer, frame);
  if (!seg) return null;
  const { strokes, sources } = inbetweenStrokes(doc, layerId, frame);
  const t = tweenOf(layer);
  const d = ensureDrawingAt(layer, frame, doc.settings.frames, 'new', false);
  d.length = 1;
  for (const s of strokes) doc.strokes.push(s);
  d.strokes.push(...strokes.map((s) => s.id));
  t.pairs ??= {};
  t.pairs[seg.k1.id] = sources.map((src, i) => [src.a, src.a ? strokes[i].id : null] as PairEntry).filter((e) => e[0] !== null);
  t.pairs[d.id] = sources.map((src, i) => [src.b ? strokes[i].id : null, src.b] as PairEntry).filter((e) => e[1] !== null);
  // the new segment keeps the arc / timing of the one it splits
  const segData = t.segments?.[seg.k1.id];
  if (segData) (t.segments ??= {})[d.id] = JSON.parse(JSON.stringify(segData)) as TweenSegmentData;
  return d;
}

/**
 * Bake in-betweens to real drawings (`drawing.tweenBaked`, not keys) on every frame (`onN` = 1) or on
 * twos (2) for every active segment that overlaps [from, to]; those segments are switched off.
 * The baked strokes are exactly the live in-betweens.
 */
export function bakeTween(doc: PDDocument, layerId: Id, range?: { from: number; to: number }, onN = 1): number {
  const layer = layerOf(doc, layerId);
  if (!layer || readTween(layer)?.enabled !== true) return 0;
  const keys = tweenKeys(layer);
  const t = tweenOf(layer);
  let made = 0;
  const segs = keys.slice(0, -1).map((k, i) => ({ k1: k, k2: keys[i + 1] })).filter(({ k1, k2 }) => !t.segments?.[k1.id]?.off && (!range || (k2.start > range.from && k1.start < range.to)));
  // compute everything first (baking changes what the tween shows)
  const plan: { frame: number; len: number; strokes: Stroke[] }[] = [];
  for (const { k1, k2 } of segs) {
    for (let f = k1.start + 1; f < k2.start; f += onN) {
      if (f < end(k1) && k1.length > 1) continue; // inside the key's own hold: nothing to compute
      plan.push({ frame: f, len: Math.min(onN, k2.start - f), strokes: inbetweenStrokes(doc, layerId, f).strokes });
    }
  }
  for (const { k1 } of segs) {
    t.segments ??= {};
    (t.segments[k1.id] ??= {}).off = true;
    if (k1.length > 1) k1.length = 1;
  }
  for (const p of plan) {
    const d = ensureDrawingAt(layer, p.frame, doc.settings.frames, 'new', false);
    d.length = p.len;
    d.tweenBaked = true;
    for (const s of p.strokes) doc.strokes.push(s);
    d.strokes.push(...p.strokes.map((s) => s.id));
    made++;
  }
  return made;
}

// ------------------------------------------------------------------ morph (option 1)

/** Model matrix of a stroke at a frame (surface, groups, own transform). */
export function strokeModelAt(doc: PDDocument, s: Stroke, frame: number): mat4 {
  const scene = evaluateScene(doc, frame);
  return scene.strokeModel ? (scene.strokeModel(s) as mat4) : mat4.create();
}

/** Shape of `b` expressed in `a`'s local space (a morph target). */
export function morphTargetFrom(doc: PDDocument, a: Stroke, b: Stroke, frame: number): MorphTarget {
  const ma = strokeModelAt(doc, a, frame), mb = strokeModelAt(doc, b, frame);
  const toA = mat4.multiply(mat4.create(), mat4.invert(mat4.create(), ma) ?? mat4.create(), mb);
  let curve = JSON.parse(JSON.stringify(b.curve)) as Stroke['curve'];
  if (!mat4.exactEquals(ma, mb)) {
    // re-express through dense samples (NURBS or Bezier alike)
    const m = toA;
    const pts = shapeSamples(b.curve).samples.pts.map(([x, y, z]): Vec3 => [
      m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14],
    ]);
    const step = Math.max(1, Math.floor(pts.length / 96));
    const thin = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    curve = curveFromPoints(thin, b.curve.closed);
  }
  return { name: (b.name as string | undefined) ?? undefined, curve, channels: JSON.parse(JSON.stringify(b.channels ?? {})), color: [...b.color] as Stroke['color'], dotWidth: typeof b.dotWidth === 'number' ? b.dotWidth : undefined };
}

/** Add targets to stroke a (returns the new morph data; the caller writes it with a command). */
export function withMorphTargets(a: Stroke, targets: MorphTarget[]) {
  const cur = readMorph(a);
  return { value: cur?.value ?? 0, targets: [...(cur?.targets ?? []), ...targets] };
}

// ------------------------------------------------------------------ generate in-betweens (option 2)

export interface BlendOptions {
  count: number;
  /** even, ease (in-out), or a custom spacing curve 0..1 -> 0..1. */
  spacing: 'even' | 'ease' | Curve1D;
  channels: boolean;
  placement: 'same' | 'spread';
  group: boolean;
  reverse?: boolean;
}

export function blendSpacing(o: BlendOptions, k: number): number {
  const x = k / (o.count + 1);
  if (o.spacing === 'even') return x;
  if (o.spacing === 'ease') return x * x * (3 - 2 * x);
  return evaluateCurve1D(o.spacing, x, resolveSlopes(o.spacing.keys));
}

/** N strokes stepping from a to b (in a's space), ordinary editable strokes without a raw recording. */
export function generateBlends(doc: PDDocument, a: Stroke, b: Stroke, o: BlendOptions, frame: number): Stroke[] {
  const ma = strokeModelAt(doc, a, frame), mb = strokeModelAt(doc, b, frame);
  const same = mat4.exactEquals(ma, mb);
  const toA = same ? null : (mat4.multiply(mat4.create(), mat4.invert(mat4.create(), ma) ?? mat4.create(), mb) as Float32Array);
  const out: Stroke[] = [];
  for (let k = 1; k <= o.count; k++) {
    const s = blendSpacing(o, k);
    const r = blendTwo(a, b, s, { toBaseB: toA, reverse: o.reverse, channels: o.channels });
    const st: Stroke = JSON.parse(JSON.stringify({ ...a, morph: undefined, raw: undefined, rawReversed: undefined })) as Stroke;
    st.id = newId('k');
    st.curve = curveFromPoints(r.points, r.closed);
    st.channels = r.channels;
    st.color = r.color;
    if (r.dotWidth !== undefined) st.dotWidth = r.dotWidth;
    st.seed = (a.seed + k * 7919) >>> 0;
    out.push(st);
  }
  return out;
}

/** Insert generated strokes: after `a` in its drawing, or one per frame on the following frames. */
export function placeBlends(doc: PDDocument, layerId: Id, a: Stroke, strokes: Stroke[], placement: 'same' | 'spread', frame: number, groupId?: Id): void {
  const layer = layerOf(doc, layerId);
  if (!layer) return;
  for (const s of strokes) {
    if (groupId) s.group = groupId;
    doc.strokes.push(s);
  }
  if (placement === 'same') {
    const d = layer.drawings.find((x) => x.strokes.includes(a.id)) ?? ensureDrawingAt(layer, frame, doc.settings.frames, 'new', false);
    const at = d.strokes.indexOf(a.id);
    d.strokes.splice(at < 0 ? d.strokes.length : at + 1, 0, ...strokes.map((s) => s.id));
    return;
  }
  strokes.forEach((s, i) => {
    const f = frame + 1 + i;
    const d = ensureDrawingAt(layer, f, doc.settings.frames, 'new', false);
    d.strokes.push(s.id);
  });
}

// ------------------------------------------------------------------ the bouncing ball sample

export function circleStroke(cx: number, cy: number, r: number, surface: Id, look: Id, color: Stroke['color'], width = 10): Stroke {
  const pts: Vec3[] = [];
  const k = 16;
  for (let i = 0; i <= k; i++) {
    // start at the top, clockwise on screen (y up): drawn the same way on every key
    const a = Math.PI / 2 - (2 * Math.PI * i) / k;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a), 0]);
  }
  return {
    id: newId('k'), kind: 'ink', surface, look, color, seed: Math.floor(Math.random() * 2 ** 31),
    curve: curveFromPoints(pts, true),
    channels: { width: { keys: [[0, width], [1, width]] }, opacity: { keys: [[0, 1], [1, 1]] } },
  };
}

/** A layer with a ball at ground (linear), top (smooth), ground (linear) on frames 0, 12, 24. */
export function buildBouncingBall(doc: PDDocument, surface: Id, look: Id): Layer {
  const ground = -260, top = 220, r = 60;
  const xs = [-420, 0, 420];
  const ys = [ground, top, ground];
  const layer: Layer = { id: newId('L'), name: 'Bouncing ball', visible: true, opacity: 1, drawings: [] };
  const keys: TweenData['keys'] = {};
  xs.forEach((x, i) => {
    const s = circleStroke(x, ys[i], r, surface, look, [0.85, 0.25, 0.12, 1], 14);
    doc.strokes.push(s);
    const d: Drawing = { id: newId('d'), start: i * 12, length: 1, strokes: [s.id] };
    layer.drawings.push(d);
    keys[d.id] = i === 1 ? { in: 'smooth', out: 'smooth' } : { in: 'linear', out: 'linear' };
  });
  layer.tween = { enabled: true, keys } satisfies TweenData;
  doc.layers.push(layer);
  establishPairs(doc, layer);
  if (doc.settings.frames < 25) doc.settings.frames = 25;
  return layer;
}

/** Height (y of the stroke centroid, layer space) of each in-between / key stroke of a layer, per frame. */
export function centroidTrack(doc: PDDocument, layerId: Id, from: number, to: number): { frame: number; x: number; y: number }[] {
  const li = doc.layers.findIndex((l) => l.id === layerId);
  const out: { frame: number; x: number; y: number }[] = [];
  for (let f = from; f <= to; f++) {
    const sc = evaluateScene(doc, f);
    const es = sc.strokes.find((e) => e.layerIndex === li);
    if (!es) continue;
    const c = centroid(es.stroke);
    out.push({ frame: f, x: c[0], y: c[1] });
  }
  return out;
}

export { resolvePairs, sceneTweenContext };
