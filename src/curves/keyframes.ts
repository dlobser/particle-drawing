/**
 * Keyframe track evaluation (spec "keys"). Keys follow the file format: { t, v, in?, out?, ... }.
 *
 * Tangent modes (per side, `in` / `out`):
 *   autoClamped (default when missing): Catmull-Rom slope limited (Fritsch-Carlson) so a segment
 *               never overshoots its keys; flat at local extremes and at the first/last key.
 *   auto        Catmull-Rom, flat at local extremes and ends, otherwise unclamped (may overshoot a little).
 *   smooth      plain Catmull-Rom (overshoots freely); end keys use the neighbouring secant.
 *   linear      secant of the segment.          flat     zero slope.
 *   stepped     (out side) hold the key value until the next key.
 *   free        explicit inSlope / outSlope (value per frame). A key with `broken: true` keeps
 *               independent in/out slopes in the editors; evaluation always reads both.
 * Weighted tangents: a segment whose start or end key has `weighted: true` is a cubic Bezier in
 * (time, value) with handle lengths outWeight / inWeight (fractions of the segment duration,
 * default 1/3), solved for time. Unweighted segments are cubic Hermite in time (identical result
 * when both weights are 1/3).
 * Before/after behaviour per track: hold, loop, loopOffset, pingPong, linear (continue slope).
 * Values are numbers or fixed-length number arrays (per component). Tracks with space 'oklab'
 * interpolate RGB(A) colours (sRGB-encoded, alpha untouched) in Oklab.
 */
import { hermite } from './curve1d';

export type TangentMode = 'auto' | 'autoClamped' | 'smooth' | 'linear' | 'stepped' | 'flat' | 'free';
export type KeyValue = number | number[];
export type Extrapolation = 'hold' | 'loop' | 'loopOffset' | 'pingPong' | 'linear';

export interface Keyframe {
  /** Optional stable key id (generated keys, selection that survives retiming). */
  id?: string;
  t: number;
  v: KeyValue;
  in?: TangentMode;
  out?: TangentMode;
  inSlope?: KeyValue;
  outSlope?: KeyValue;
  /** Weighted tangents: handle length as a fraction of the adjacent segment duration. */
  weighted?: boolean;
  inWeight?: number;
  outWeight?: number;
  /** Free tangents edited independently on each side. */
  broken?: boolean;
}

/** The parts of a Track the evaluator reads. */
export interface TrackLike {
  keys: readonly Keyframe[];
  pre?: Extrapolation;
  post?: Extrapolation;
  /** 'oklab': colour values interpolated perceptually. */
  space?: 'linear' | 'oklab';
}

export const TANGENT_MODES: TangentMode[] = ['auto', 'autoClamped', 'smooth', 'flat', 'linear', 'stepped', 'free'];
export const EXTRAPOLATIONS: Extrapolation[] = ['hold', 'loop', 'loopOffset', 'pingPong', 'linear'];

const comp = (v: KeyValue | undefined, c: number): number => (v === undefined ? 0 : typeof v === 'number' ? v : v[c] ?? 0);
const dims = (v: KeyValue) => (typeof v === 'number' ? 0 : v.length);

function autoSlope(keys: readonly Keyframe[], i: number, c: number, mode: TangentMode): number {
  const n = keys.length;
  if (n < 2) return 0;
  if (mode === 'smooth') {
    const a = keys[Math.max(0, i - 1)], b = keys[Math.min(n - 1, i + 1)];
    return (comp(b.v, c) - comp(a.v, c)) / Math.max(1e-9, b.t - a.t);
  }
  if (i <= 0 || i >= n - 1) return 0;
  const p = keys[i - 1], k = keys[i], nx = keys[i + 1];
  const vp = comp(p.v, c), vk = comp(k.v, c), vn = comp(nx.v, c);
  const sl = (vk - vp) / Math.max(1e-9, k.t - p.t);
  const sr = (vn - vk) / Math.max(1e-9, nx.t - k.t);
  if (sl * sr <= 0) return 0; // local extremum: flat, no overshoot
  const m = (vn - vp) / Math.max(1e-9, nx.t - p.t);
  if (mode === 'auto') return m;
  const lim = 3 * Math.min(Math.abs(sl), Math.abs(sr));
  return Math.sign(m) * Math.min(Math.abs(m), lim);
}

/** Resolved slope (value per frame) of key i on one side, for component c. */
export function keySlope(keys: readonly Keyframe[], i: number, side: 'in' | 'out', c = 0): number {
  const k = keys[i];
  const mode = (side === 'in' ? k.in : k.out) ?? 'autoClamped';
  switch (mode) {
    case 'linear': {
      const j = side === 'in' ? i - 1 : i + 1;
      const o = keys[j];
      if (!o) return 0;
      return (comp(o.v, c) - comp(k.v, c)) / (o.t - k.t || 1e-9);
    }
    case 'flat': case 'stepped': return 0;
    case 'free': return comp(side === 'in' ? k.inSlope : k.outSlope, c);
    default: return autoSlope(keys, i, c, mode);
  }
}

/** x(s) of a Bezier with control x values 0, a, b, 1. */
const bez = (p0: number, p1: number, p2: number, p3: number, s: number) => {
  const r = 1 - s;
  return r * r * r * p0 + 3 * r * r * s * p1 + 3 * r * s * s * p2 + s * s * s * p3;
};

/** Solve x(s) = x for a monotone Bezier with control x 0, a, b, 1 (a, b in 0..1). */
function solveBezierX(a: number, b: number, x: number): number {
  let lo = 0, hi = 1, s = x;
  for (let it = 0; it < 40; it++) {
    const xs = bez(0, a, b, 1, s);
    if (Math.abs(xs - x) < 1e-7) break;
    if (xs < x) lo = s; else hi = s;
    s = (lo + hi) / 2;
  }
  return s;
}

function evalSegment(keys: readonly Keyframe[], lo: number, t: number, c: number): number {
  const a = keys[lo], b = keys[lo + 1];
  const dt = b.t - a.t;
  const va = comp(a.v, c), vb = comp(b.v, c);
  if (dt <= 0) return vb;
  const m0 = keySlope(keys, lo, 'out', c);
  const m1 = keySlope(keys, lo + 1, 'in', c);
  const x = (t - a.t) / dt;
  if (a.weighted || b.weighted) {
    const wa = Math.min(1, Math.max(0, a.outWeight ?? 1 / 3));
    const wb = Math.min(1, Math.max(0, b.inWeight ?? 1 / 3));
    const s = solveBezierX(wa, 1 - wb, x);
    return bez(va, va + m0 * wa * dt, vb - m1 * wb * dt, vb, s);
  }
  return hermite(va, vb, m0, m1, dt, x);
}

function evalInside(keys: readonly Keyframe[], t: number): KeyValue {
  const n = keys.length;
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
  if (typeof a.v === 'number') return evalSegment(keys, lo, t, 0);
  return a.v.map((_, c) => evalSegment(keys, lo, t, c));
}

const addScaled = (v: KeyValue, d: KeyValue, k: number): KeyValue =>
  typeof v === 'number' ? v + comp(d, 0) * k : v.map((x, c) => x + comp(d, c) * k);
const sub = (a: KeyValue, b: KeyValue): KeyValue => (typeof a === 'number' ? a - comp(b, 0) : a.map((x, c) => x - comp(b, c)));

function evalRaw(track: TrackLike, keys: readonly Keyframe[], t: number): KeyValue {
  const n = keys.length;
  const first = keys[0], last = keys[n - 1];
  const dur = last.t - first.t;
  const before = t < first.t, after = t > last.t;
  if ((!before && !after) || n < 2 || dur <= 0) return evalInside(keys, t);
  const mode = (before ? track.pre : track.post) ?? 'hold';
  switch (mode) {
    case 'linear': {
      const end = before ? 0 : n - 1;
      const k = keys[end];
      if ((before ? k.out : keys[n - 2].out) === 'stepped') return cloneValue(k.v);
      const side = before ? 'out' : 'in';
      const slope: KeyValue = typeof k.v === 'number' ? keySlope(keys, end, side, 0) : k.v.map((_, c) => keySlope(keys, end, side, c));
      return addScaled(k.v, slope, t - k.t);
    }
    case 'loop': case 'loopOffset': case 'pingPong': {
      const rel = t - first.t;
      const cycle = Math.floor(rel / dur);
      let local = rel - cycle * dur;
      if (mode === 'pingPong' && Math.abs(cycle) % 2 === 1) local = dur - local;
      const v = evalInside(keys, first.t + local);
      if (mode === 'loopOffset') return addScaled(v, sub(last.v, first.v), cycle);
      return v;
    }
    default:
      return cloneValue(before ? first.v : last.v);
  }
}

/** Keys must be sorted by t. Returns undefined for an empty track. Holds outside the key range. */
export function evaluateTrack(keys: readonly Keyframe[], t: number): KeyValue | undefined {
  if (keys.length === 0) return undefined;
  return evalInside(keys, t);
}

/** Full evaluation of a track: extrapolation and colour space included. */
export function evaluateTrackObject(track: TrackLike, t: number): KeyValue | undefined {
  const keys = track.keys;
  if (keys.length === 0) return undefined;
  if (track.space === 'oklab' && dims(keys[0].v) >= 3) {
    const lab = keys.map((k) => ({ ...k, v: rgbaToOklab(k.v as number[]), inSlope: undefined, outSlope: undefined }));
    const v = evalRaw(track, lab, t) as number[];
    return oklabToRgba(v);
  }
  return evalRaw(track, keys, t);
}

const cloneValue = (v: KeyValue): KeyValue => (typeof v === 'number' ? v : [...v]);

export function sortKeyframes(keys: Keyframe[]): Keyframe[] {
  return [...keys].sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------------------------------------
// Oklab (Björn Ottosson). Inputs are sRGB-encoded 0..1; alpha (4th component) passes through.

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055);

export function rgbaToOklab(c: readonly number[]): number[] {
  const r = toLinear(c[0]), g = toLinear(c[1]), b = toLinear(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const out = [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
  for (let i = 3; i < c.length; i++) out.push(c[i]);
  return out;
}

export function oklabToRgba(c: readonly number[]): number[] {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3;
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3;
  const s = (c[0] - 0.0894841775 * c[1] - 1.291485548 * c[2]) ** 3;
  const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
  const out = [
    clamp01(toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    clamp01(toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    clamp01(toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
  for (let i = 3; i < c.length; i++) out.push(c[i]);
  return out;
}
