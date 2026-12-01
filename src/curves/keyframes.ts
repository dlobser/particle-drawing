/**
 * Keyframe track evaluation. Keys follow the file format: { t, v, in?, out? }.
 * Tangent modes: auto (default, clamped Catmull-Rom; flat at ends and extremes), linear, stepped,
 * flat, free (uses inSlope/outSlope). Interpolation is cubic Hermite in time.
 * Values may be numbers or fixed-length number arrays (evaluated per component).
 */
import { hermite } from './curve1d';

export type TangentMode = 'auto' | 'linear' | 'stepped' | 'flat' | 'free';
export type KeyValue = number | number[];

export interface Keyframe {
  t: number;
  v: KeyValue;
  in?: TangentMode;
  out?: TangentMode;
  inSlope?: KeyValue;
  outSlope?: KeyValue;
}

const comp = (v: KeyValue | undefined, c: number): number => (v === undefined ? 0 : typeof v === 'number' ? v : v[c] ?? 0);

function autoSlope(keys: readonly Keyframe[], i: number, c: number): number {
  if (i <= 0 || i >= keys.length - 1) return 0;
  const p = keys[i - 1], k = keys[i], n = keys[i + 1];
  const vp = comp(p.v, c), vk = comp(k.v, c), vn = comp(n.v, c);
  const sl = (vk - vp) / Math.max(1e-9, k.t - p.t);
  const sr = (vn - vk) / Math.max(1e-9, n.t - k.t);
  if (sl * sr <= 0) return 0; // local extremum: flat, no overshoot
  const m = (vn - vp) / Math.max(1e-9, n.t - p.t);
  const lim = 3 * Math.min(Math.abs(sl), Math.abs(sr));
  return Math.sign(m) * Math.min(Math.abs(m), lim);
}

function slopeFor(keys: readonly Keyframe[], i: number, side: 'in' | 'out', segSlope: number, c: number): number {
  const k = keys[i];
  const mode = (side === 'in' ? k.in : k.out) ?? 'auto';
  switch (mode) {
    case 'linear': return segSlope;
    case 'flat': case 'stepped': return 0;
    case 'free': return comp(side === 'in' ? k.inSlope : k.outSlope, c);
    default: return autoSlope(keys, i, c);
  }
}

function evalComponent(keys: readonly Keyframe[], lo: number, t: number, c: number): number {
  const a = keys[lo], b = keys[lo + 1];
  const dt = b.t - a.t;
  const va = comp(a.v, c), vb = comp(b.v, c);
  if (dt <= 0) return vb;
  const seg = (vb - va) / dt;
  const m0 = slopeFor(keys, lo, 'out', seg, c);
  const m1 = slopeFor(keys, lo + 1, 'in', seg, c);
  return hermite(va, vb, m0, m1, dt, (t - a.t) / dt);
}

/** Keys must be sorted by t. Returns undefined for an empty track. */
export function evaluateTrack(keys: readonly Keyframe[], t: number): KeyValue | undefined {
  const n = keys.length;
  if (n === 0) return undefined;
  const first = keys[0], last = keys[n - 1];
  if (t <= first.t) return cloneValue(first.v);
  if (t >= last.t) return cloneValue(last.v);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = keys[lo];
  if (a.out === 'stepped') return cloneValue(a.v);
  if (typeof a.v === 'number') return evalComponent(keys, lo, t, 0);
  return a.v.map((_, c) => evalComponent(keys, lo, t, c));
}

const cloneValue = (v: KeyValue): KeyValue => (typeof v === 'number' ? v : [...v]);

export function sortKeyframes(keys: Keyframe[]): Keyframe[] {
  return [...keys].sort((a, b) => a.t - b.t);
}
