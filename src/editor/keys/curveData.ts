/**
 * Data layer of the Curves tab (CurveView.tsx): which curves are graphed, the value of each curve and
 * key on the value axis, the value range to frame, and the timing graph of shape keys. Pure (no DOM).
 *
 * Value tracks graph their keyed value (one curve per vector component). Shape tracks (path `shape`,
 * core/tween/shapeKeys.ts) key whole shapes, not numbers, so they graph their TIMING: the value axis is
 * the key index (key 0 at 0, key 1 at 1, ...) and the curve is the progress through the keys over time,
 * computed with the same tween timing maths the shape evaluation uses (`interpolateSegment` with the
 * key types, after the segment's `timing` remap). Moving a key in time retimes the shape; its value
 * cannot be dragged (it is its place in the order). Handles of inner keys set a custom speed.
 */
import type { Track } from '../../core';
import { isShapeTrack, setShapeKeyType, shapeKeySide } from '../../core/tween/shapeKeys';
import { evaluateCurve1D, resolveSlopes } from '../../curves/curve1d';
import { evaluateTrackObject, type Keyframe, type TrackLike } from '../../curves/keyframes';
import { interpolateSegment, smoothTangent } from '../../curves/tweenTiming';
import type { Row } from './model';

export interface GraphCurve {
  track: Track;
  comp: number;
  color: string;
  /** Shape-key timing curve (value = key index). */
  shape: boolean;
  /** Value range of the keys (normalised view: value -> 0..1). */
  lo: number;
  hi: number;
}

const COMP_COLORS = ['#e8564f', '#5cc46a', '#4f8de8', '#cccccc'];
const getV = (v: Keyframe['v'], c: number) => (typeof v === 'number' ? v : v[c] ?? 0);

/** Curves to graph for the leaf rows of the curve list (`chosen` = track ids picked in the list; empty = all). */
export function graphCurves(rows: readonly Row[], chosen: ReadonlySet<string>): GraphCurve[] {
  const out: GraphCurve[] = [];
  for (const r of rows) {
    const tr = r.track;
    if (!tr || (chosen.size && !r.tracks.some((t) => chosen.has(t.id)))) continue;
    if (isShapeTrack(tr)) {
      out.push({ track: tr, comp: 0, color: r.color, shape: true, lo: 0, hi: Math.max(1, tr.keys.length - 1) });
      continue;
    }
    const n = typeof tr.keys[0]?.v === 'number' || !tr.keys.length ? 1 : Math.min(4, (tr.keys[0].v as number[]).length);
    for (let c = 0; c < n; c++) {
      const vals = tr.keys.map((k) => getV(k.v, c));
      let lo = Math.min(...vals), hi = Math.max(...vals);
      if (!(hi - lo > 1e-9)) { lo -= 0.5; hi += 0.5; }
      out.push({ track: tr, comp: c, color: n > 1 ? COMP_COLORS[c] : r.color, shape: false, lo, hi });
    }
  }
  return out;
}

/** Value of a curve at time t (shape: progress in key indices). */
export function curveValueAt(c: GraphCurve, t: number): number {
  if (c.shape) return shapeProgress(c.track.keys, t);
  if (!c.track.keys.length) return 0;
  return getV(evaluateTrackObject(c.track as TrackLike, t)!, c.comp);
}

/** Value of key `index` (index into track.keys) on the value axis. */
export function keyGraphValue(c: GraphCurve, index: number): number {
  return c.shape ? index : getV(c.track.keys[index].v, c.comp);
}

/** Value range of a set of curves' keys ([lo, hi]); null without keys. Normalised: 0..1. */
export function valueRange(curves: readonly GraphCurve[], normalized = false): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (const c of curves) {
    if (!c.track.keys.length) continue;
    if (normalized) { lo = Math.min(lo, 0); hi = Math.max(hi, 1); continue; }
    for (let i = 0; i < c.track.keys.length; i++) {
      const v = keyGraphValue(c, i);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  if (!Number.isFinite(lo)) return null;
  if (hi - lo < 1e-6) { lo -= 0.5; hi += 0.5; }
  return [lo, hi];
}

// ------------------------------------------------------------------ shape-key timing

const sorted = (keys: readonly Keyframe[]) => (keys.every((k, i) => i === 0 || keys[i - 1].t <= k.t) ? keys : [...keys].sort((a, b) => a.t - b.t));
const timingSlopes = new WeakMap<object, ReturnType<typeof resolveSlopes>>();

/**
 * Progress through shape keys at time t: i + (0..1) between key i and key i+1, with the key types and the
 * segment's timing curve exactly as the shape evaluation applies them (holds before the first / after the last key).
 */
export function shapeProgress(keysIn: readonly Keyframe[], t: number): number {
  const keys = sorted(keysIn);
  const n = keys.length;
  if (n === 0) return 0;
  if (t <= keys[0].t) return 0;
  if (t >= keys[n - 1].t) return n - 1;
  let i = 0;
  while (i < n - 2 && t >= keys[i + 1].t) i++;
  const k1 = keys[i], k2 = keys[i + 1];
  const h = k2.t - k1.t;
  if (!(h > 0)) return i + 1;
  let s = (t - k1.t) / h;
  const timing = (k1 as { timing?: { keys: [number, number, ...unknown[]][] } }).timing;
  if (timing?.keys?.length) {
    let sl = timingSlopes.get(timing);
    if (!sl) timingSlopes.set(timing, (sl = resolveSlopes(timing.keys as never)));
    s = evaluateCurve1D(timing as never, s, sl);
  }
  return interpolateSegment(
    { v0: i > 0 ? i - 1 : undefined, v1: i, v2: i + 1, v3: i + 2 < n ? i + 2 : undefined },
    { t0: i > 0 ? keys[i - 1].t : undefined, t1: k1.t, t2: k2.t, t3: i + 2 < n ? keys[i + 2].t : undefined },
    shapeKeySide(k1, 'out'),
    shapeKeySide(k2, 'in'),
    s,
  );
}

/** The smooth tangent of shape key i in key indices per frame (0 for the first / last key: no neighbour). */
export function shapeSmoothSlope(keys: readonly Keyframe[], i: number): number {
  const p = keys[i - 1], k = keys[i], q = keys[i + 1];
  if (!p || !k || !q) return 0;
  return smoothTangent(i - 1, i, i + 1, k.t - p.t, q.t - k.t);
}

/**
 * Slope (key indices per frame) of the timing curve leaving (out) / arriving at (in) shape key i, or null
 * when that side has no handle: no segment there, a hold, or an end key (its speed cannot be set: the
 * smooth tangent there is 0, so only the key type changes it).
 */
export function shapeKeyHandleSlope(keysIn: readonly Keyframe[], i: number, side: 'in' | 'out'): number | null {
  const keys = sorted(keysIn);
  const k = keys[i];
  const nb = keys[side === 'in' ? i - 1 : i + 1];
  if (!k || !nb || shapeSmoothSlope(keys, i) <= 0) return null;
  if (side === 'out' && shapeKeySide(k, 'out').type === 'hold') return null;
  if (side === 'in' && shapeKeySide(nb, 'out').type === 'hold') return null;
  const d = Math.min(0.01, Math.abs(nb.t - k.t) * 0.01);
  return side === 'out' ? (shapeProgress(keys, k.t + d) - i) / d : (i - shapeProgress(keys, k.t - d)) / d;
}

/**
 * Dragging a shape key's handle to `slope` (key indices per frame): the key becomes custom with speed =
 * slope / smooth slope (0 = stops there, 1 = smooth, 2 = twice as fast), on both sides unless the key is broken.
 * Mutates the key. Returns false when the key's speed cannot be set (end key).
 */
export function setShapeKeySlope(keys: readonly Keyframe[], i: number, side: 'in' | 'out', slope: number): boolean {
  const m = shapeSmoothSlope(keys, i);
  if (!(m > 0)) return false;
  const speed = Math.round(Math.min(6, Math.max(0, slope / m)) * 1000) / 1000;
  setShapeKeyType(keys[i], 'custom', keys[i].broken ? side : 'both', speed);
  return true;
}
