/**
 * Layer tween evaluation (pure): at time t, if t lies strictly between two key drawings of a tweened
 * layer, return the in-between strokes (and which key strokes they replace). Also: morph targets.
 *
 * Keys are the layer's drawings (except baked in-betweens) in start order; a key's time is its start
 * frame. Between keys K_i and K_i+1 every pair of strokes is blended through the segment with tangents
 * from K_i-1 and K_i+2 (see curves/tweenTiming.ts for the key types). Layer pre/post behaviour
 * (loop, ping-pong, hold) maps the time first, so a looping tween loops.
 */
import { evaluateCurve1D, resolveSlopes } from '../../curves/curve1d';
import { IDENTITY_MAP, type ParamMap } from '../../curves/tweenMatch';
import { steppedLocalTime, type TweenKeySide } from '../../curves/tweenTiming';
import { layerSourceFrame } from '../defaults';
import type { Drawing, Id, Layer, Look, Stroke } from '../types';
import { blendSegment, correspondence, curveFromPoints, type BlendResult, type ChainNode } from './blend';
import { resolvePairs, type ResolvedPair } from './pairs';
import { keySides, readMorph, readTween, tweenEnabled, tweenKeys, type MissingMode, type TweenData } from './types';

export interface TweenContext {
  /** Evaluated stroke (keyed copy) by id, or undefined when missing / hidden. */
  stroke(id: Id): Stroke | undefined;
  /** Column-major 4x4 taking stroke `other`'s local space into stroke `base`'s (null = same space). */
  toBase(base: Stroke, other: Stroke): ArrayLike<number> | null;
  /** Look by id (only needed for lookMode 'blend'). */
  look?(id: Id): Look | undefined;
}

/** Info carried by in-between strokes (`stroke.__tween`). */
export interface TweenStrokeInfo {
  layer: Id;
  /** Key drawing that starts the segment. */
  segment: Id;
  /** Source strokes: a in the first key, b in the next (either may be null). */
  a: Id | null;
  b: Id | null;
  /** Progress 0..1 after timing. */
  s: number;
  time: number;
}

export interface SegmentAt {
  index: number;
  keys: Drawing[];
  k1: Drawing;
  k2: Drawing;
  /** Time inside the layer's own timeline (pre/post behaviour applied). */
  local: number;
  /** Progress 0..1 (stepping and timing applied). */
  s: number;
}

/** The tween segment active at time t, or null (on a key, outside keys, segment off, tween off). */
export function tweenSegmentAt(layer: Layer, time: number): SegmentAt | null {
  if (!tweenEnabled(layer)) return null;
  const tw = readTween(layer)!;
  const keys = tweenKeys(layer);
  if (keys.length < 2) return null;
  const fi = Math.floor(time + 1e-6);
  const frac = Math.max(0, time - fi);
  const src = layerSourceFrame(layer, fi) + frac;
  let i = -1;
  for (let k = 0; k < keys.length - 1; k++) {
    if (src > keys[k].start + 1e-9 && src < keys[k + 1].start - 1e-9) {
      i = k;
      break;
    }
  }
  if (i < 0) return null;
  const k1 = keys[i], k2 = keys[i + 1];
  if (tw.segments?.[k1.id]?.off) return null;
  const h = k2.start - k1.start;
  const local = steppedLocalTime(src - k1.start, Math.max(1, Math.round(tw.step ?? 1)));
  let s = local / h;
  const timing = tw.segments?.[k1.id]?.timing;
  if (timing?.keys?.length) s = evaluateCurve1D(timing, s, resolveSlopes(timing.keys));
  return { index: i, keys, k1, k2, local, s };
}

/** Pairs of the segment starting at key index i (strokes that exist and are visible). */
export function segmentPairs(tw: TweenData, keys: Drawing[], i: number, ctx: Pick<TweenContext, 'stroke'>): ResolvedPair[] {
  const ids = (d: Drawing) => d.strokes.filter((id) => ctx.stroke(id));
  return resolvePairs(ids(keys[i]), ids(keys[i + 1]), tw.pairs?.[keys[i].id]);
}

export interface LayerTweenResult {
  segment: SegmentAt;
  /** In-between strokes in draw order. */
  strokes: Stroke[];
}

const quickHash = (r: BlendResult): string => {
  let h = 2166136261 >>> 0;
  const mix = (x: number) => {
    const v = Math.round(x * 4096);
    h = Math.imul(h ^ (v & 0xffff), 16777619) >>> 0;
    h = Math.imul(h ^ (v >>> 16), 16777619) >>> 0;
  };
  for (const p of r.points) {
    mix(p[0]);
    mix(p[1]);
    mix(p[2]);
  }
  for (const [id, c] of Object.entries(r.channels)) {
    mix(id.length);
    for (const k of c.keys) {
      mix(k[0]);
      mix(k[1]);
    }
  }
  for (const c of r.color) mix(c);
  mix(r.dotWidth ?? -1);
  mix(r.revealHead ?? -1);
  return h.toString(36) + ':' + r.points.length;
};

/** Build the stroke for a blend result, inheriting everything else (Look, effects, group) from `base`. */
export function tweenStroke(base: Stroke, r: BlendResult, id: Id, extra: Record<string, unknown> = {}): Stroke {
  const out: Stroke = { ...base, id, curve: curveFromPoints(r.points, r.closed), channels: r.channels, color: r.color, ...extra };
  delete out.raw;
  delete out.rawReversed;
  delete out.morph;
  if (r.dotWidth !== undefined) out.dotWidth = r.dotWidth;
  if (r.revealHead !== undefined) out.reveal = { ...((base.reveal as object | undefined) ?? { mode: 'whole' }), head: r.revealHead };
  out.__bakeKey = quickHash(r);
  return out;
}

function blendLooks(a: Look | undefined, b: Look | undefined, s: number): Record<string, unknown> | undefined {
  if (!a || !b || a.styles.length !== b.styles.length || a.styles.some((st, i) => st.type !== b.styles[i].type)) return undefined;
  const out: Record<string, unknown> = {};
  a.styles.forEach((st, i) => {
    const o = b.styles[i];
    for (const [k, v] of Object.entries(st)) {
      const w = o[k];
      if (typeof v === 'number' && typeof w === 'number' && v !== w) out[`styles.${i}.${k}`] = v + (w - v) * s;
    }
  });
  return out;
}

/** In-between strokes of a tweened layer at time t (null when t is not inside an active segment). */
export function evaluateLayerTween(layer: Layer, time: number, ctx: TweenContext): LayerTweenResult | null {
  const seg = tweenSegmentAt(layer, time);
  if (!seg) return null;
  const tw = readTween(layer)!;
  const { keys, index: i } = seg;
  const missing: MissingMode = tw.missing ?? 'fade';
  const corners = tw.matchCorners !== false;
  const segOff = (k: number) => k < 0 || k >= keys.length - 1 || !!tw.segments?.[keys[k].id]?.off;
  const pairs = segmentPairs(tw, keys, i, ctx);
  const prevPairs = segOff(i - 1) ? [] : segmentPairs(tw, keys, i - 1, ctx);
  const nextPairs = segOff(i + 1) ? [] : segmentPairs(tw, keys, i + 1, ctx);
  const t1 = keys[i].start, t2 = keys[i + 1].start;
  const times = { t0: i > 0 ? keys[i - 1].start : undefined, t1, t2, t3: i + 2 < keys.length ? keys[i + 2].start : undefined };
  const k1 = keySides(tw, keys[i].id), k2 = keySides(tw, keys[i + 1].id);
  const k1out: TweenKeySide = k1.out;
  const k2in: TweenKeySide = k2.in;
  const pivot = tw.segments?.[keys[i].id]?.arc?.pivot ?? null;
  const out: Stroke[] = [];
  const map = (x: Stroke, y: Stroke, rev: boolean | undefined): ParamMap => correspondence(x.curve, y.curve, rev, corners);
  for (const p of pairs) {
    const A = p.a ? ctx.stroke(p.a) : undefined;
    const B = p.b ? ctx.stroke(p.b) : undefined;
    const base = A ?? B;
    if (!base) continue;
    const tb = (x: Stroke) => (x === base ? null : ctx.toBase(base, x));
    const real = (x: Stroke): ChainNode => ({ shape: x, toBase: tb(x) });
    const virt = (x: Stroke): ChainNode => ({ shape: x, toBase: tb(x), virtual: missing });
    const n1 = A ? real(A) : virt(B!);
    const n2 = B ? real(B) : virt(A!);
    const m12 = A && B ? map(A, B, p.reverse) : IDENTITY_MAP;
    let n0: ChainNode | undefined, m01: ParamMap | undefined, n3: ChainNode | undefined, m23: ParamMap | undefined;
    if (A) {
      const pp = prevPairs.find((q) => q.b === A.id);
      const P = pp?.a ? ctx.stroke(pp.a) : undefined;
      if (pp && P) {
        n0 = real(P);
        m01 = map(P, A, pp.reverse);
      } else if (pp) {
        n0 = virt(A);
        m01 = IDENTITY_MAP;
      }
    }
    if (B) {
      const np = nextPairs.find((q) => q.a === B.id);
      const C = np?.b ? ctx.stroke(np.b) : undefined;
      if (np && C) {
        n3 = real(C);
        m23 = map(B, C, np.reverse);
      } else if (np) {
        n3 = virt(B);
        m23 = IDENTITY_MAP;
      }
    }
    const r = blendSegment({ nodes: [n0, n1, n2, n3], maps: [m01, m12, m23], times, k1out, k2in, s: seg.s, pivot });
    const info: TweenStrokeInfo = { layer: layer.id, segment: keys[i].id, a: p.a, b: p.b, s: seg.s, time };
    const extra: Record<string, unknown> = { __tween: info };
    if (A && B && A.look !== B.look) {
      if ((tw.lookMode ?? 'switch') === 'blend') {
        const ov = blendLooks(ctx.look?.(A.look), ctx.look?.(B.look), Math.min(1, Math.max(0, seg.s)));
        if (ov) extra.lookOverrides = { ...((A.lookOverrides as object | undefined) ?? {}), ...ov };
        else if (seg.s >= 0.5) extra.look = B.look;
      } else if (seg.s >= 0.5) {
        extra.look = B.look;
        extra.lookOverrides = B.lookOverrides;
      }
    }
    out.push(tweenStroke(base, r, `${base.id}~tw`, extra));
  }
  return { segment: seg, strokes: out };
}

// ------------------------------------------------------------------ morph

/** A stroke with morph targets, blended at its (evaluated) `morph.value`. Unchanged at value 0. */
export function applyMorph(stroke: Stroke): Stroke {
  const m = readMorph(stroke);
  if (!m) return stroke;
  const n = m.targets.length;
  const v = Math.min(n, Math.max(0, Number(m.value) || 0));
  if (v <= 1e-9) return stroke;
  const shapes = [stroke, ...m.targets.map((t) => ({ curve: t.curve, channels: t.channels ?? {}, color: t.color ?? stroke.color, dotWidth: t.dotWidth, reveal: stroke.reveal }))];
  const i = Math.min(n - 1, Math.floor(v));
  const s = v - i;
  const rev = (k: number) => {
    const r = m.targets[k - 1]?.reverse;
    return r === 1 ? true : r === -1 ? false : undefined;
  };
  const mp = (k: number) => correspondence(shapes[k].curve, shapes[k + 1].curve, rev(k + 1), true);
  const side = (k: number): TweenKeySide => ({ type: k === 0 || k === n ? 'linear' : 'smooth' });
  const r = blendSegment({
    nodes: [i > 0 ? { shape: shapes[i - 1] } : undefined, { shape: shapes[i] }, { shape: shapes[i + 1] }, i + 2 <= n ? { shape: shapes[i + 2] } : undefined],
    maps: [i > 0 ? mp(i - 1) : undefined, mp(i), i + 2 <= n ? mp(i + 1) : undefined],
    times: { t0: i > 0 ? i - 1 : undefined, t1: i, t2: i + 1, t3: i + 2 <= n ? i + 2 : undefined },
    k1out: side(i),
    k2in: side(i + 1),
    s,
  });
  const out = tweenStroke(stroke, r, stroke.id);
  out.morph = stroke.morph;
  if (stroke.reveal === undefined) delete out.reveal;
  return out;
}
