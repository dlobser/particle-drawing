/**
 * Tween timing: how a value moves THROUGH a sequence of keys (key drawings, morph targets).
 *
 * Every tracked scalar (a point's x, y, z, a channel sample, a colour component) is interpolated with a
 * cubic Hermite in time between two keys. The tangents come from one rule per key side, shared by
 * every scalar of the drawing (only the clamping at local extrema is per scalar):
 *
 *   smooth  parabola through the neighbouring keys (non-uniform Catmull-Rom), clamped: 0 at a local
 *           extremum (no overshoot), at most 3x the smaller secant (monotone); missing neighbour = 0
 *   linear  corner: the segment on this side is a constant-acceleration (parabolic) arc whose fastest
 *           point is this key: m = 2 x secant - m(other end); two linear ends = straight, constant speed
 *   flat    0 (comes to a full stop)
 *   hold    out side: the value holds until the next key (stepped); in side behaves like flat
 *   custom  the smooth tangent x `speed` (0 = flat, 1 = smooth, 2 = twice as fast)
 *
 * Bouncing ball: ground (linear) - top (smooth) - ground (linear) at equal spacing gives the exact
 * parabola y = h (2s - s^2) on the way up: fastest at the ground, zero vertical speed at the top.
 */

export type TweenKeyType = 'smooth' | 'linear' | 'flat' | 'hold' | 'custom';
export const TWEEN_KEY_TYPES: TweenKeyType[] = ['smooth', 'linear', 'flat', 'hold', 'custom'];

export interface TweenKeySide {
  type: TweenKeyType;
  /** Custom: multiplier of the smooth tangent (default 1). */
  speed?: number;
}

export interface TimingKey {
  /** Key time (frames). */
  t: number;
  in: TweenKeySide;
  out: TweenKeySide;
}

/** Neighbourhood of one segment: values at keys i-1, i, i+1, i+2 (outer ones may be missing). */
export interface SegmentValues {
  v0?: number;
  v1: number;
  v2: number;
  v3?: number;
}

export interface SegmentTimes {
  t0?: number;
  t1: number;
  t2: number;
  t3?: number;
}

const EPS = 1e-12;

/** Clamped parabolic (smooth) tangent at a key from its neighbours (value per frame). */
export function smoothTangent(vPrev: number | undefined, v: number, vNext: number | undefined, hPrev: number, hNext: number): number {
  if (vPrev === undefined || vNext === undefined || !(hPrev > 0) || !(hNext > 0)) return 0;
  const d0 = (v - vPrev) / hPrev;
  const d1 = (vNext - v) / hNext;
  if (d0 * d1 <= 0) return 0; // local extremum (or flat on one side): no overshoot
  const m = (hNext * d0 + hPrev * d1) / (hPrev + hNext);
  const lim = 3 * Math.min(Math.abs(d0), Math.abs(d1));
  return Math.abs(m) > lim ? Math.sign(m) * lim : m;
}

/** Tangent of one key side ignoring the 'linear' rule (which needs the other end). */
function sideTangent(side: TweenKeySide, vPrev: number | undefined, v: number, vNext: number | undefined, hPrev: number, hNext: number): number {
  switch (side.type) {
    case 'flat':
    case 'hold':
      return 0;
    case 'custom':
      return smoothTangent(vPrev, v, vNext, hPrev, hNext) * (side.speed ?? 1);
    default:
      return smoothTangent(vPrev, v, vNext, hPrev, hNext);
  }
}

/** [m1, m2]: tangents (value per frame) at the start (out side of key 1) and end (in side of key 2). */
export function segmentTangents(v: SegmentValues, t: SegmentTimes, k1out: TweenKeySide, k2in: TweenKeySide): [number, number] {
  const h = t.t2 - t.t1;
  if (!(h > 0)) return [0, 0];
  const sec = (v.v2 - v.v1) / h;
  const h0 = t.t0 !== undefined ? t.t1 - t.t0 : 0;
  const h2 = t.t3 !== undefined ? t.t3 - t.t2 : 0;
  const lin1 = k1out.type === 'linear';
  const lin2 = k2in.type === 'linear';
  if (lin1 && lin2) return [sec, sec];
  const raw1 = lin1 ? 0 : sideTangent(k1out, v.v0, v.v1, v.v2, h0, h);
  const raw2 = lin2 ? 0 : sideTangent(k2in, v.v1, v.v2, v.v3, h, h2);
  const quad = (other: number) => {
    let m = 2 * sec - other;
    if (m * sec < 0) m = 0;
    return m;
  };
  return [lin1 ? quad(raw2) : raw1, lin2 ? quad(raw1) : raw2];
}

/** Hermite value at s (0..1) of the segment between keys 1 and 2. */
export function hermiteSegment(v1: number, v2: number, m1: number, m2: number, h: number, s: number): number {
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v1 + (s3 - 2 * s2 + s) * h * m1 + (-2 * s3 + 3 * s2) * v2 + (s3 - s2) * h * m2;
}

/** Interpolate one scalar through a segment at progress s (0..1, already remapped by any timing curve). */
export function interpolateSegment(v: SegmentValues, t: SegmentTimes, k1out: TweenKeySide, k2in: TweenKeySide, s: number): number {
  if (k1out.type === 'hold') return s >= 1 - EPS ? v.v2 : v.v1;
  // timing curves may overshoot (progress outside 0..1): continue along the straight line between the keys
  if (s <= 0) return v.v1 + s * (v.v2 - v.v1);
  if (s >= 1) return v.v2 + (s - 1) * (v.v2 - v.v1);
  const [m1, m2] = segmentTangents(v, t, k1out, k2in);
  return hermiteSegment(v.v1, v.v2, m1, m2, t.t2 - t.t1, s);
}

/** Angle (radians) a2 moved to within pi of a1. */
export function unwrapAngle(a1: number, a2: number): number {
  let d = a2 - a1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a1 + d;
}

/** Degrees: b moved to within 180 of a (hue shortest arc). */
export function unwrapDegrees(a: number, b: number): number {
  let d = b - a;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return a + d;
}

/** Built-in segment timing presets (progress 0..1 -> 0..1), as Curve1D keys. */
export const TIMING_PRESETS: Record<string, { keys: [number, number, (number | null)?, (number | null)?][]; interp?: 'bezier' | 'linear' | 'step' }> = {
  Linear: { keys: [[0, 0, 1, 1], [1, 1, 1, 1]] },
  'Ease in': { keys: [[0, 0, 0, 0], [1, 1, 2, 2]] },
  'Ease out': { keys: [[0, 0, 2, 2], [1, 1, 0, 0]] },
  'Ease in-out': { keys: [[0, 0, 0, 0], [1, 1, 0, 0]] },
  Overshoot: { keys: [[0, 0, 0, 0], [0.7, 1.1, 0, 0], [1, 1, 0, 0]] },
  Bounce: { keys: [[0, 0, 0, 0], [0.55, 1, 3, -2], [0.75, 0.85, 0, 0], [0.9, 1, 2, -1], [0.96, 0.96, 0, 0], [1, 1, 0, 0]] },
  Steps: { keys: [[0, 0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1, 1]], interp: 'step' },
};

/**
 * Stepping ("on twos"): the time inside a segment snapped down to multiples of `step` frames from the
 * segment start, so each computed pose is held `step` frames (the key itself is held on its first frames).
 */
export function steppedLocalTime(local: number, step: number): number {
  if (!(step > 1)) return local;
  return Math.floor(local / step + 1e-9) * step;
}
