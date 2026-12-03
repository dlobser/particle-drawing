/**
 * Shape keys: a stroke's own shape keyed over time (Edit tool > Key shape). Pure maths.
 *
 * Storage (docs/DECISIONS.md "Shape keys live in a track"): one track per stroke with
 * `path: 'shape'`, so the dope sheet, undo, copy/paste, retiming, mute/solo/lock work as for any key.
 * Each key is a `Keyframe` (`v` unused, 0) carrying `shape` = { curve, channels?, color?, dotWidth?,
 * pins? } in the stroke's own local space, and optionally `timing` (a progress remap 0..1 -> 0..1 for
 * the segment that starts at this key). The interpolation type of each key side reuses the keyframe
 * tangent fields: autoClamped/auto/smooth/missing = smooth, linear, flat, stepped = hold, free = custom
 * (speed in inSlope / outSlope). The maths is the tween timing (curves/tweenTiming.ts): every number
 * moves through the keys on the same clamped Hermite as key drawings and morph targets.
 *
 * Correspondence: keys with the same number of points (the usual case: they were made from each
 * other) correspond point by point (handles included). When counts differ, the anchors are aligned
 * by normalised arc length (an edit-distance alignment of the anchor positions) and the missing
 * anchors are inserted into the other keys by exact de Casteljau splits at the same fraction of the
 * matched span, so every key gets one common topology and inserting a point on one key does not
 * disturb the others. NURBS keys with identical structure (degree, knots, CV count) interpolate their
 * CVs and weights; anything else interpolates the Bezier equivalents.
 *
 * Partial keys (`shape.pins` = point indices of that key): the key moves only those points; every
 * other point follows the keys that are not partial (each point has its own key list). If no key is
 * whole, partial keys count as whole. Channels, colour and dot width follow whole keys only.
 *
 * Before the first key and after the last the shape holds. Exactly on a whole key the result is that
 * key's own curve (its own point count), so editing there edits the key as it was stored.
 */
import { buildArcLengthTable, paramAtLength } from '../../curves/arcLength';
import { anchorCount, segmentCount, type BezierPath } from '../../curves/bezier';
import { evaluateCurve1D, resolveSlopes, type Curve1D } from '../../curves/curve1d';
import { oklabToRgba, rgbaToOklab, type Keyframe } from '../../curves/keyframes';
import { editableCvCount, type NurbsCurve } from '../../curves/nurbs';
import { isNurbsCurve, withNurbs } from '../../curves/nurbsStroke';
import { interpolateSegment, unwrapDegrees, type SegmentTimes, type TweenKeySide, type TweenKeyType } from '../../curves/tweenTiming';
import { channelNeutral } from '../channels';
import type { Id, PDDocument, RGBA, Stroke, StrokeCurve, Track } from '../types';
import { curveSignature } from './blend';

export const SHAPE_PATH = 'shape';

/** The shape stored in a key (stroke-local space). */
export interface ShapeData {
  curve: StrokeCurve;
  /** Per-line channel curves (absent = the key does not animate them: the stroke's own apply). */
  channels?: Record<string, Curve1D>;
  color?: RGBA;
  dotWidth?: number;
  /** Partial key: only these point indices (of this key's curve) are pinned. */
  pins?: number[];
}

export interface ShapeKeyframe extends Keyframe {
  shape: ShapeData;
  /** Progress remap (0..1 -> 0..1) of the segment starting at this key. */
  timing?: Curve1D;
}

/** What a shape evaluates to (the parts of a stroke shape keys replace). */
export interface ShapeResult {
  curve: StrokeCurve;
  channels: Record<string, Curve1D>;
  color: RGBA;
  dotWidth?: number;
}

export const isShapeTrack = (t: { path: string }) => t.path === SHAPE_PATH;

const hasShape = (k: Keyframe): k is ShapeKeyframe => {
  const s = (k as ShapeKeyframe).shape;
  return !!s && typeof s === 'object' && !!s.curve && Array.isArray(s.curve.points) && s.curve.points.length >= 9;
};

/** Valid shape keys of a track, in time order. */
export function shapeKeysOf(track: Track | undefined): ShapeKeyframe[] {
  if (!track || !isShapeTrack(track)) return [];
  const ks = track.keys.filter(hasShape);
  return ks.length > 1 ? ks.slice().sort((a, b) => a.t - b.t) : ks;
}

export function shapeTrackFor(doc: PDDocument, strokeId: Id): Track | undefined {
  return doc.tracks.find((t) => t.target === strokeId && isShapeTrack(t));
}

/** The track applies (not muted, not silenced by another track's solo). */
export function shapeTrackLive(doc: PDDocument, t: Track): boolean {
  if (t.mute === true) return false;
  return t.solo === true || !doc.tracks.some((x) => x.solo === true);
}

/** First and last key time, or null without keys. */
export function shapeKeyRange(track: Track | undefined): [number, number] | null {
  const ks = shapeKeysOf(track);
  return ks.length ? [ks[0].t, ks[ks.length - 1].t] : null;
}

/** `time` lies strictly inside a key range (a non-empty one). */
export function shapeRangeActive(range: unknown, time: number): boolean {
  if (!Array.isArray(range) || range.length !== 2) return false;
  const [a, b] = range as [number, number];
  return b - a > 1e-9 && time > a + 1e-9 && time < b - 1e-9;
}

/** The shape changes with time at `time`: strictly between the first and the last key. */
export function shapeKeysTimeDependent(track: Track | undefined, time: number): boolean {
  return shapeRangeActive(shapeKeyRange(track), time);
}

// ------------------------------------------------------------------ key types

/** Interpolation of one side of a shape key, read from the keyframe tangent fields. */
export function shapeKeySide(k: Keyframe, side: 'in' | 'out'): TweenKeySide {
  const slope = side === 'in' ? k.inSlope : k.outSlope;
  switch (k[side]) {
    case 'linear':
      return { type: 'linear' };
    case 'flat':
      return { type: 'flat' };
    case 'stepped':
      return { type: 'hold' };
    case 'free':
      return { type: 'custom', speed: typeof slope === 'number' ? slope : 1 };
    default:
      return { type: 'smooth' };
  }
}

export const shapeKeyType = (k: Keyframe, side: 'in' | 'out' = 'out'): TweenKeyType => shapeKeySide(k, side).type;

/** Set a shape key's type (mutates the key). Custom keeps / takes `speed` (default 1). */
export function setShapeKeyType(k: Keyframe, type: TweenKeyType, side: 'in' | 'out' | 'both' = 'both', speed?: number): void {
  const sides: ('in' | 'out')[] = side === 'both' ? ['in', 'out'] : [side];
  for (const s of sides) {
    const slopeKey = s === 'in' ? 'inSlope' : 'outSlope';
    if (type === 'smooth') delete k[s];
    else k[s] = type === 'hold' ? 'stepped' : type === 'custom' ? 'free' : type;
    if (type === 'custom') k[slopeKey] = speed ?? (typeof k[slopeKey] === 'number' ? (k[slopeKey] as number) : 1);
    else delete k[slopeKey];
  }
}

// ------------------------------------------------------------------ topology

interface PathData {
  pts: number[];
  closed: boolean;
  /** Original anchor index of each anchor (-1 = inserted). */
  orig: number[];
}

const pathOf = (d: PathData): BezierPath => ({ closed: d.closed, points: d.pts });

/** Normalised arc-length position of each anchor (closed: plus 1 for the return to anchor 0). */
function anchorArcs(d: PathData): number[] {
  const p = pathOf(d);
  const n = anchorCount(p);
  const segs = segmentCount(p);
  const steps = 16;
  const table = buildArcLengthTable(p, steps);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (table.total > 1e-12) out.push(table.lengths[Math.min(table.lengths.length - 1, i * steps)] / table.total);
    else out.push(segs ? Math.min(1, i / segs) : 0);
  }
  if (d.closed) out.push(1);
  return out;
}

/** Insert an anchor at normalised arc length u (exact split). Returns its index. */
function splitAt(d: PathData, u: number): number {
  const p = pathOf(d);
  const segs = segmentCount(p);
  const n = anchorCount(p);
  if (!segs) {
    d.pts.push(...d.pts.slice(0, 9));
    d.orig.push(-1);
    return n;
  }
  const table = buildArcLengthTable(p, 32);
  const x = paramAtLength(table, Math.min(1, Math.max(0, u)) * table.total) * segs;
  const i = Math.min(segs - 1, Math.max(0, Math.floor(x)));
  const t = Math.min(1, Math.max(0, x - i));
  const j = (i + 1) % n;
  const P = d.pts;
  const p0 = P.slice(i * 9, i * 9 + 3), p1 = P.slice(i * 9 + 6, i * 9 + 9), p2 = P.slice(j * 9 + 3, j * 9 + 6), p3 = P.slice(j * 9, j * 9 + 3);
  const lerp = (a: number[], b: number[]) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const a = lerp(p0, p1), b = lerp(p1, p2), c = lerp(p2, p3);
  const e = lerp(a, b), f = lerp(b, c);
  const m = lerp(e, f);
  P.splice(i * 9 + 6, 3, ...a);
  P.splice(j * 9 + 3, 3, ...c);
  P.splice((i + 1) * 9, 0, ...m, ...e, ...f);
  d.orig.splice(i + 1, 0, -1);
  return i + 1;
}

/**
 * Align two increasing position lists (first and last always matched): edit-distance alignment where
 * matching costs the position difference and leaving an anchor unmatched costs half a mean spacing.
 * Returns the matched index pairs in order.
 */
export function alignAnchors(a: readonly number[], b: readonly number[]): [number, number][] {
  const na = a.length, nb = b.length;
  if (na < 2 || nb < 2) return [[0, 0]];
  const G = 0.5 / Math.max(na, nb, 2);
  // interior a[1..na-2], b[1..nb-2]
  const I = na - 2, J = nb - 2;
  const C = new Float64Array((I + 1) * (J + 1));
  const W = J + 1;
  for (let i = 0; i <= I; i++) C[i * W] = i * G;
  for (let j = 0; j <= J; j++) C[j] = j * G;
  for (let i = 1; i <= I; i++) {
    for (let j = 1; j <= J; j++) {
      const m = C[(i - 1) * W + j - 1] + Math.abs(a[i] - b[j]);
      const x = C[(i - 1) * W + j] + G;
      const y = C[i * W + j - 1] + G;
      C[i * W + j] = Math.min(m, x, y);
    }
  }
  const pairs: [number, number][] = [[na - 1, nb - 1]];
  let i = I, j = J;
  while (i > 0 && j > 0) {
    const here = C[i * W + j];
    if (Math.abs(here - (C[(i - 1) * W + j - 1] + Math.abs(a[i] - b[j]))) < 1e-12) {
      pairs.push([i, j]);
      i--;
      j--;
    } else if (Math.abs(here - (C[(i - 1) * W + j] + G)) < 1e-12) i--;
    else j--;
  }
  pairs.push([0, 0]);
  return pairs.reverse();
}

/** Open a closed path (the closing segment becomes a last anchor equal to the first). */
function opened(d: PathData): PathData {
  if (!d.closed) return d;
  const first = d.pts.slice(0, 9);
  return { pts: [...d.pts, ...first], closed: false, orig: [...d.orig, -1] };
}

/** Give every curve one common anchor topology (see the file header). */
export function unifyBezier(curves: readonly StrokeCurve[]): { paths: number[][]; orig: number[][]; closed: boolean } {
  let paths: PathData[] = curves.map((c) => ({ pts: c.points.slice(0, Math.floor(c.points.length / 9) * 9), closed: !!c.closed, orig: [...Array(Math.floor(c.points.length / 9)).keys()] }));
  const closed = paths.every((p) => p.closed);
  if (!closed) paths = paths.map(opened);
  const count = (d: PathData) => d.pts.length / 9;
  const group: PathData[] = [paths[0]];
  for (let k = 1; k < paths.length; k++) {
    const B = paths[k];
    const A = group[0];
    if (count(B) === count(A)) {
      group.push(B);
      continue;
    }
    const a = anchorArcs(A), b = anchorArcs(B);
    const pairs = alignAnchors(a, b);
    const insB: number[] = [];
    const insG: number[][] = group.map(() => []);
    const arcsG = group.map((g) => (g === A ? a : anchorArcs(g)));
    for (let q = 0; q + 1 < pairs.length; q++) {
      const [i0, j0] = pairs[q], [i1, j1] = pairs[q + 1];
      const spanA = a[i1] - a[i0], spanB = b[j1] - b[j0];
      for (let x = i0 + 1; x < i1; x++) {
        const f = spanA > 1e-12 ? (a[x] - a[i0]) / spanA : (x - i0) / (i1 - i0);
        insB.push(b[j0] + f * spanB);
      }
      for (let y = j0 + 1; y < j1; y++) {
        const f = spanB > 1e-12 ? (b[y] - b[j0]) / spanB : (y - j0) / (j1 - j0);
        group.forEach((_, gi) => insG[gi].push(arcsG[gi][i0] + f * (arcsG[gi][i1] - arcsG[gi][i0])));
      }
    }
    for (const u of insB.sort((x, y) => y - x)) splitAt(B, u);
    group.forEach((g, gi) => {
      for (const u of insG[gi].sort((x, y) => y - x)) splitAt(g, u);
    });
    // guard (numerical edge cases): pad the shorter ones at the middle of their last segment
    const target = Math.max(count(B), ...group.map(count));
    for (const d of [B, ...group]) {
      while (count(d) < target) {
        const arcs = anchorArcs(d);
        const last = d.closed ? arcs.length - 2 : arcs.length - 2;
        splitAt(d, (arcs[last] + arcs[last + 1]) / 2);
      }
    }
    group.push(B);
  }
  return { paths: group.map((g) => g.pts), orig: group.map((g) => g.orig), closed };
}

// ------------------------------------------------------------------ preparation (cached)

interface Prepared {
  sig: string;
  keys: ShapeKeyframe[];
  times: number[];
  kind: 'bezier' | 'nurbs';
  closed: boolean;
  stride: number;
  count: number;
  vals: Float64Array[];
  whole: boolean[];
  /** Point groups sharing one key list (indices into keys). */
  groups: { list: number[]; points: number[] }[];
  /** Keys that drive channels / colour / dot width. */
  wholeList: number[];
  sameCount: boolean;
  nurbs?: NurbsCurve;
}

function sameNurbs(curves: readonly StrokeCurve[]): NurbsCurve[] | null {
  if (!curves.every((c) => isNurbsCurve(c))) return null;
  const ns = curves.map((c) => c.nurbs!);
  const a = ns[0];
  for (const n of ns) {
    if (n.degree !== a.degree || n.closed !== a.closed || (n.wrap ?? 0) !== (a.wrap ?? 0) || n.cvs.length !== a.cvs.length || n.knots.length !== a.knots.length) return null;
    for (let i = 0; i < n.knots.length; i++) if (Math.abs(n.knots[i] - a.knots[i]) > 1e-9) return null;
  }
  return ns;
}

function signature(keys: readonly ShapeKeyframe[]): string {
  let s = '';
  for (const k of keys) {
    s += `${k.id ?? ''}:${k.t}:${k.in ?? ''}:${k.out ?? ''}:${String(k.inSlope ?? '')}:${String(k.outSlope ?? '')}:${curveSignature(k.shape.curve)}:${k.shape.curve.points.length}:${k.shape.curve.closed ? 1 : 0}:${k.shape.pins?.join('.') ?? '*'}:${k.timing ? JSON.stringify(k.timing.keys) : ''}|`;
  }
  return s;
}

const prepCache = new WeakMap<object, Prepared>();

function prepare(owner: object, keys: ShapeKeyframe[]): Prepared {
  const sig = signature(keys);
  const hit = prepCache.get(owner);
  if (hit && hit.sig === sig) return hit;
  const curves = keys.map((k) => k.shape.curve);
  const nurbs = sameNurbs(curves);
  let kind: Prepared['kind'] = 'bezier';
  let stride = 9;
  let vals: Float64Array[];
  let orig: number[][];
  let closed: boolean;
  let count: number;
  let editable = 0;
  if (nurbs) {
    kind = 'nurbs';
    stride = 4;
    count = nurbs[0].cvs.length / 3;
    closed = nurbs[0].closed;
    editable = editableCvCount(nurbs[0]);
    vals = nurbs.map((n) => {
      const v = new Float64Array(count * 4);
      for (let i = 0; i < count; i++) {
        v[i * 4] = n.cvs[i * 3];
        v[i * 4 + 1] = n.cvs[i * 3 + 1];
        v[i * 4 + 2] = n.cvs[i * 3 + 2];
        v[i * 4 + 3] = n.weights?.[i] ?? 1;
      }
      return v;
    });
    orig = nurbs.map(() => [...Array(count).keys()].map((i) => (editable > 0 ? i % editable : i)));
  } else {
    const u = unifyBezier(curves);
    closed = u.closed;
    count = u.paths[0].length / 9;
    vals = u.paths.map((p) => Float64Array.from(p));
    orig = u.orig;
  }
  const whole = keys.map((k) => !k.shape.pins);
  const anyWhole = whole.some(Boolean);
  const pinned = keys.map((k, ki) => (whole[ki] ? null : new Set(orig[ki].map((o, p) => (o >= 0 && k.shape.pins!.includes(o) ? p : -1)).filter((p) => p >= 0))));
  const byList = new Map<string, { list: number[]; points: number[] }>();
  for (let p = 0; p < count; p++) {
    const list: number[] = [];
    keys.forEach((_, ki) => {
      if (!anyWhole || whole[ki] || pinned[ki]!.has(p)) list.push(ki);
    });
    const id = list.join(',');
    let g = byList.get(id);
    if (!g) byList.set(id, (g = { list, points: [] }));
    g.points.push(p);
  }
  const prep: Prepared = {
    sig, keys, times: keys.map((k) => k.t), kind, closed, stride, count, vals, whole,
    groups: [...byList.values()],
    wholeList: keys.map((_, i) => i).filter((i) => !anyWhole || whole[i]),
    sameCount: curves.every((c) => c.points.length === curves[0].points.length && !!c.closed === !!curves[0].closed),
    nurbs: nurbs ? nurbs[0] : undefined,
  };
  prepCache.set(owner, prep);
  return prep;
}

// ------------------------------------------------------------------ evaluation

const EPS = 1e-9;

type Where = { at: number } | { k: [number | undefined, number, number, number | undefined]; times: SegmentTimes; s: number; k1out: TweenKeySide; k2in: TweenKeySide };

/** Where `time` falls in a key list (indices into prep.keys). */
function locate(prep: Prepared, list: readonly number[], time: number): Where {
  const t = (i: number) => prep.times[list[i]];
  if (time <= t(0) + EPS) return { at: list[0] };
  const last = list.length - 1;
  if (time >= t(last) - EPS) return { at: list[last] };
  let i = 0;
  while (i < last - 1 && time >= t(i + 1) - EPS) i++;
  if (Math.abs(time - t(i)) <= EPS) return { at: list[i] };
  const k1 = prep.keys[list[i]], k2 = prep.keys[list[i + 1]];
  const h = t(i + 1) - t(i);
  let s = (time - t(i)) / h;
  if (k1.timing?.keys?.length) s = evaluateCurve1D(k1.timing, s, resolveSlopes(k1.timing.keys));
  return {
    k: [i > 0 ? list[i - 1] : undefined, list[i], list[i + 1], i + 2 <= last ? list[i + 2] : undefined],
    times: { t0: i > 0 ? t(i - 1) : undefined, t1: t(i), t2: t(i + 1), t3: i + 2 <= last ? t(i + 2) : undefined },
    s,
    k1out: shapeKeySide(k1, 'out'),
    k2in: shapeKeySide(k2, 'in'),
  };
}

function interp(w: Exclude<Where, { at: number }>, v0: number | undefined, v1: number, v2: number, v3: number | undefined): number {
  return interpolateSegment({ v0, v1, v2, v3 }, w.times, w.k1out, w.k2in, w.s);
}

const slopeCache = new WeakMap<Curve1D, ReturnType<typeof resolveSlopes>>();
function chValue(c: Curve1D | undefined, id: string, u: number): number {
  if (!c || !c.keys?.length) return channelNeutral(id);
  let s = slopeCache.get(c);
  if (!s) slopeCache.set(c, (s = resolveSlopes(c.keys)));
  return evaluateCurve1D(c, u, s);
}

function channelsOf(k: ShapeKeyframe | undefined, base: Record<string, Curve1D>): Record<string, Curve1D> | undefined {
  if (!k) return undefined;
  return k.shape.channels ?? base;
}

function blendChannels(w: Exclude<Where, { at: number }>, chs: (Record<string, Curve1D> | undefined)[]): Record<string, Curve1D> {
  const ids = new Set<string>();
  for (const c of chs) if (c) for (const id of Object.keys(c)) ids.add(id);
  const out: Record<string, Curve1D> = {};
  for (const id of ids) {
    const cs = chs.map((c) => (c ? c[id] : undefined));
    const real = cs.filter((c, i) => chs[i] !== undefined);
    const json = real.map((c) => JSON.stringify(c ?? null));
    if (json.every((j) => j === json[0]) && cs[1]) {
      out[id] = cs[1];
      continue;
    }
    const xs = new Set<number>();
    for (let i = 0; i <= 32; i++) xs.add(i / 32);
    for (const c of cs) if (c) for (const k of c.keys) if (k[0] >= 0 && k[0] <= 1) xs.add(k[0]);
    const sorted = [...xs].sort((a, b) => a - b);
    const keys: [number, number][] = [];
    for (const x of sorted) {
      if (keys.length && x - keys[keys.length - 1][0] < 1e-6) continue;
      const v = (i: number) => (chs[i] ? chValue(cs[i], id, x) : undefined);
      let v0 = v(0), v2 = v(2)!, v3 = v(3);
      const v1 = v(1)!;
      if (id === 'hue') {
        v2 = unwrapDegrees(v1, v2);
        if (v0 !== undefined) v0 = unwrapDegrees(v1, v0);
        if (v3 !== undefined) v3 = unwrapDegrees(v2, v3);
      }
      keys.push([x, interp(w, v0, v1, v2, v3)]);
    }
    out[id] = { keys, interp: 'linear' };
  }
  return out;
}

/** Evaluate shape keys at `time`. `base` supplies what keys leave out (channels / colour). Null without keys. */
export function evaluateShapeKeys(owner: object, keys: ShapeKeyframe[], time: number, base: { channels?: Record<string, Curve1D>; color: RGBA; dotWidth?: unknown }): ShapeResult | null {
  if (!keys.length) return null;
  const baseCh = base.channels ?? {};
  const own = (k: ShapeKeyframe): ShapeResult => ({
    curve: k.shape.curve,
    channels: k.shape.channels ?? baseCh,
    color: k.shape.color ?? base.color,
    dotWidth: typeof k.shape.dotWidth === 'number' ? k.shape.dotWidth : typeof base.dotWidth === 'number' ? base.dotWidth : undefined,
  });
  if (keys.length === 1) return own(keys[0]);
  const prep = prepare(owner, keys);
  // exactly on a whole key: that key as stored
  for (let i = 0; i < keys.length; i++) if (prep.whole[i] && Math.abs(keys[i].t - time) <= EPS) return own(keys[i]);
  if (prep.wholeList.length === keys.length) {
    if (time <= keys[0].t) return own(keys[0]);
    if (time >= keys[keys.length - 1].t) return own(keys[keys.length - 1]);
  }

  // points / CVs
  const S = prep.stride;
  const out = new Float64Array(prep.count * S);
  for (const g of prep.groups) {
    const w = locate(prep, g.list, time);
    if ('at' in w) {
      const v = prep.vals[w.at];
      for (const p of g.points) for (let c = 0; c < S; c++) out[p * S + c] = v[p * S + c];
      continue;
    }
    const [a, b, c, d] = w.k;
    const V0 = a !== undefined ? prep.vals[a] : undefined, V1 = prep.vals[b], V2 = prep.vals[c], V3 = d !== undefined ? prep.vals[d] : undefined;
    for (const p of g.points) {
      for (let q = 0; q < S; q++) {
        const o = p * S + q;
        out[o] = interp(w, V0?.[o], V1[o], V2[o], V3?.[o]);
      }
    }
  }

  // channels, colour, dot width: whole keys
  const ww = locate(prep, prep.wholeList, time);
  let channels: Record<string, Curve1D>, color: RGBA, dotWidth: number | undefined;
  let typesFrom: ShapeKeyframe;
  if ('at' in ww) {
    const o = own(keys[ww.at]);
    channels = o.channels;
    color = o.color;
    dotWidth = o.dotWidth;
    typesFrom = keys[ww.at];
  } else {
    const ks = ww.k.map((i) => (i === undefined ? undefined : keys[i]));
    channels = blendChannels(ww, ks.map((k) => channelsOf(k, baseCh)));
    const labs = ks.map((k) => (k ? rgbaToOklab(k.shape.color ?? base.color) : undefined));
    const lab = [0, 1, 2, 3].map((c) => interp(ww, labs[0]?.[c], labs[1]![c], labs[2]![c], labs[3]?.[c]));
    color = oklabToRgba(lab).map((v) => Math.min(1, Math.max(0, v))) as RGBA;
    const dw = ks.map((k) => (k ? (typeof k.shape.dotWidth === 'number' ? k.shape.dotWidth : typeof base.dotWidth === 'number' ? base.dotWidth : undefined) : undefined));
    dotWidth = dw[1] !== undefined && dw[2] !== undefined ? interp(ww, dw[0], dw[1], dw[2], dw[3]) : dw[1] ?? dw[2];
    typesFrom = ww.s < 0.5 ? ks[1]! : ks[2]!;
  }

  let curve: StrokeCurve;
  if (prep.kind === 'nurbs') {
    const n0 = prep.nurbs!;
    const cvs: number[] = [];
    const weights: number[] = [];
    let rational = false;
    for (let i = 0; i < prep.count; i++) {
      cvs.push(out[i * 4], out[i * 4 + 1], out[i * 4 + 2]);
      weights.push(out[i * 4 + 3]);
      if (Math.abs(out[i * 4 + 3] - 1) > 1e-12) rational = true;
    }
    const n: NurbsCurve = { ...n0, cvs, knots: n0.knots.slice() };
    if (rational || n0.weights) n.weights = weights;
    else delete n.weights;
    curve = withNurbs({ ...typesFrom.shape.curve }, n);
  } else {
    const points = Array.from(out);
    curve = { type: 'bezier', closed: prep.closed, count: prep.count, points };
    const types = typesFrom.shape.curve.pointTypes;
    if (types && prep.sameCount && types.length === prep.count) curve.pointTypes = types.slice();
  }
  return { curve, channels, color, dotWidth };
}

/** FNV-style hash of a shape result (bake cache key of computed strokes). */
export function shapeHash(r: ShapeResult): string {
  let h = 2166136261 >>> 0;
  const mix = (x: number) => {
    const v = Math.round(x * 4096);
    h = Math.imul(h ^ (v & 0xffff), 16777619) >>> 0;
    h = Math.imul(h ^ (v >>> 16), 16777619) >>> 0;
  };
  for (const x of r.curve.points) mix(x);
  if (r.curve.nurbs) for (const x of r.curve.nurbs.cvs) mix(x);
  for (const [id, c] of Object.entries(r.channels)) {
    mix(id.length);
    for (const k of c.keys) {
      mix(k[0]);
      mix(k[1]);
    }
  }
  for (const c of r.color) mix(c);
  mix(r.dotWidth ?? -1);
  return 'sk' + h.toString(36) + ':' + r.curve.points.length;
}

/**
 * The stroke with its shape keys applied at `time` (a copy; `stroke` itself when the track has no keys).
 * `pending` (an edited-but-not-keyed shape at this frame) wins over the keys.
 */
export function applyShapeKeys(stroke: Stroke, track: Track, time: number, pending?: ShapeData): Stroke {
  const keys = shapeKeysOf(track);
  let r: ShapeResult | null;
  if (pending?.curve) {
    r = {
      curve: pending.curve,
      channels: pending.channels ?? stroke.channels ?? {},
      color: pending.color ?? stroke.color,
      dotWidth: typeof pending.dotWidth === 'number' ? pending.dotWidth : undefined,
    };
  } else r = evaluateShapeKeys(track, keys, time, stroke);
  if (!r) return stroke;
  const out: Stroke = { ...stroke, curve: r.curve, channels: r.channels, color: r.color };
  if (r.dotWidth !== undefined) out.dotWidth = r.dotWidth;
  out.__bakeKey = shapeHash(r);
  if (keys.length > 1) out.__shapeRange = [keys[0].t, keys[keys.length - 1].t];
  return out;
}

/** The shape fields of a stroke (what Key shape stores). */
export function shapeOfStroke(s: Pick<Stroke, 'curve' | 'channels' | 'color'> & { dotWidth?: unknown }, includeChannels = true): ShapeData {
  const out: ShapeData = { curve: structuredClone(s.curve) };
  if (includeChannels) {
    out.channels = structuredClone(s.channels ?? {});
    out.color = [...s.color] as RGBA;
    if (typeof s.dotWidth === 'number') out.dotWidth = s.dotWidth;
  }
  return out;
}
