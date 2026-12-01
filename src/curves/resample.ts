/**
 * Resampling of stroke curves (spec "curves" > Resample tool): Reduce, Smooth, Even, Adaptive,
 * By time, Restore raw. All functions are pure and return new Bezier paths. Channel curves live on
 * normalised arc length, so reshaping a stroke never needs to touch them; the helpers at the end
 * remap channel curves for operations that change which part of the line u refers to (cut, join).
 */
import { buildArcLengthTable, paramAtLength, polylineLength } from './arcLength';
import { type BezierPath, BEZIER_STRIDE, anchorCount, getAnchor, getHandleIn, getHandleOut, sampleBezier } from './bezier';
import { type Curve1D, type CurveKey, evaluateCurve1D, resolveSlopes } from './curve1d';
import { dedupePoints, fitBezierPath, measureMaxError, pointSegmentDistance } from './fit';
import { type Vec3, add, distance, dot, normalize, scale, sub } from './vec3';

// ---------------------------------------------------------------------------- raw recording

export interface RawLike {
  layout?: string;
  count: number;
  data: number[];
}

/** Positions and time stamps (ms) from a raw recording, whatever its field layout. */
export function rawPositions(raw: RawLike): { points: Vec3[]; times: number[] } {
  const fields = (raw.layout ?? 'x y z pressure tiltX tiltY twist t').split(/\s+/);
  const stride = fields.length;
  const ix = fields.indexOf('x'), iy = fields.indexOf('y'), iz = fields.indexOf('z'), it = fields.indexOf('t');
  const points: Vec3[] = [];
  const times: number[] = [];
  const n = Math.min(raw.count, Math.floor(raw.data.length / stride));
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    points.push([raw.data[o + ix], raw.data[o + iy], iz >= 0 ? raw.data[o + iz] : 0]);
    times.push(it >= 0 ? raw.data[o + it] : i * 8);
  }
  return { points, times };
}

// ---------------------------------------------------------------------------- reduce

export interface ReduceResult {
  path: BezierPath;
  /** Anchor count. */
  count: number;
  /** Max distance from the raw samples to the curve (units). */
  maxError: number;
  tolerance: number;
}

export function reduceWithTolerance(points: readonly Vec3[], tolerance: number, cornerAngleDeg = 60): ReduceResult {
  const fit = fitBezierPath(points, { tolerance, cornerAngleDeg });
  return { path: fit.path, count: anchorCount(fit.path), maxError: fit.maxError, tolerance };
}

/** Tolerance range for the Reduce slider: amount 0 = every point, 1 = very few. */
export function reduceTolerance(points: readonly Vec3[], amount: number): number {
  const len = Math.max(1, polylineLength(points));
  const lo = 0.02, hi = Math.max(lo * 2, len * 0.08);
  const a = Math.min(1, Math.max(0, amount));
  return lo * Math.pow(hi / lo, a);
}

/** Reduce slider: refit to the raw samples with a tolerance that grows with `amount` (0..1). */
export function reduce(points: readonly Vec3[], amount: number, cornerAngleDeg = 60): ReduceResult {
  return reduceWithTolerance(points, reduceTolerance(points, amount), cornerAngleDeg);
}

/** Fewest anchors with at most `targetCount` anchors (binary search on tolerance). */
export function reduceToCount(points: readonly Vec3[], targetCount: number, cornerAngleDeg = 60): ReduceResult {
  let lo = 0, hi = 1;
  let best = reduce(points, 1, cornerAngleDeg);
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const r = reduce(points, mid, cornerAngleDeg);
    if (r.count <= targetCount) {
      best = r;
      hi = mid;
    } else lo = mid;
  }
  return best;
}

// ---------------------------------------------------------------------------- auto handles

/** Bezier through the points with Catmull-Rom (auto) handles. */
export function catmullRomPath(pts: readonly Vec3[], closed = false, tension = 1): BezierPath {
  const n = pts.length;
  const points: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const prev = i > 0 ? pts[i - 1] : closed ? pts[n - 1] : a;
    const next = i < n - 1 ? pts[i + 1] : closed ? pts[0] : a;
    let tan = scale(sub(next, prev), tension / 6);
    if (!closed && (i === 0 || i === n - 1) && n > 1) {
      // end handles point a third of the way to the neighbour
      tan = i === 0 ? scale(sub(next, a), 1 / 3) : scale(sub(a, prev), 1 / 3);
    }
    points.push(...a, ...sub(a, tan), ...add(a, tan));
  }
  return { closed, points };
}

/** Recompute auto (Catmull-Rom) handles for selected anchors of an existing path. */
export function autoHandles(path: BezierPath, which?: ReadonlySet<number>): BezierPath {
  const n = anchorCount(path);
  const anchors: Vec3[] = [];
  for (let i = 0; i < n; i++) anchors.push(getAnchor(path, i));
  const cr = catmullRomPath(anchors, path.closed);
  const points = [...path.points];
  for (let i = 0; i < n; i++) {
    if (which && !which.has(i)) continue;
    for (let k = 3; k < 9; k++) points[i * 9 + k] = cr.points[i * 9 + k];
  }
  return { closed: path.closed, points };
}

// ---------------------------------------------------------------------------- smooth

export interface SmoothOptions {
  /** 0..1 per iteration. */
  strength: number;
  iterations: number;
  /** Keep the end anchors where they are (open paths). Default true. */
  pinEnds?: boolean;
}

/** Average neighbouring anchors (count unchanged). Handles move with their anchor and are re-smoothed. */
export function smoothPath(path: BezierPath, o: SmoothOptions): BezierPath {
  const n = anchorCount(path);
  if (n < 3) return { closed: path.closed, points: [...path.points] };
  let anchors: Vec3[] = [];
  for (let i = 0; i < n; i++) anchors.push(getAnchor(path, i));
  const pin = o.pinEnds ?? true;
  const s = Math.min(1, Math.max(0, o.strength));
  for (let it = 0; it < Math.max(0, Math.round(o.iterations)); it++) {
    const next = anchors.map((a) => [...a] as Vec3);
    for (let i = 0; i < n; i++) {
      const isEnd = !path.closed && (i === 0 || i === n - 1);
      if (isEnd && pin) continue;
      const prev = anchors[path.closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
      const nx = anchors[path.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const avg: Vec3 = [(prev[0] + nx[0]) / 2, (prev[1] + nx[1]) / 2, (prev[2] + nx[2]) / 2];
      next[i] = add(anchors[i], scale(sub(avg, anchors[i]), s));
    }
    anchors = next;
  }
  // Blend the handles toward auto handles in proportion to the strength.
  const cr = catmullRomPath(anchors, path.closed);
  const points: number[] = [];
  const k = Math.min(1, s * Math.max(1, o.iterations) * 0.5);
  for (let i = 0; i < n; i++) {
    const a0 = getAnchor(path, i);
    const a = anchors[i];
    const hin = add(a, sub(getHandleIn(path, i), a0));
    const hout = add(a, sub(getHandleOut(path, i), a0));
    const cin: Vec3 = [cr.points[i * 9 + 3], cr.points[i * 9 + 4], cr.points[i * 9 + 5]];
    const cout: Vec3 = [cr.points[i * 9 + 6], cr.points[i * 9 + 7], cr.points[i * 9 + 8]];
    points.push(...a, ...add(hin, scale(sub(cin, hin), k)), ...add(hout, scale(sub(cout, hout), k)));
  }
  return { closed: path.closed, points };
}

// ---------------------------------------------------------------------------- even / adaptive

/** Dense polyline of a path (by arc length). */
export function densePath(path: BezierPath, count = 512): Vec3[] {
  const table = buildArcLengthTable(path, 48);
  const out: Vec3[] = [];
  for (let i = 0; i < count; i++) out.push(sampleBezier(path, paramAtLength(table, (table.total * i) / (count - 1))).position);
  return out;
}

export function pathLength(path: BezierPath): number {
  return buildArcLengthTable(path, 32).total;
}

/** Redistribute anchors at equal arc length, by count or by spacing (units). */
export function evenPath(path: BezierPath, opts: { count?: number; spacing?: number }): BezierPath {
  const table = buildArcLengthTable(path, 48);
  const len = table.total;
  let count = opts.count ?? (opts.spacing ? Math.round(len / Math.max(1e-6, opts.spacing)) + 1 : anchorCount(path));
  count = Math.max(2, Math.min(4096, Math.round(count)));
  const pts: Vec3[] = [];
  const last = path.closed ? count : count - 1;
  for (let i = 0; i < count; i++) pts.push(sampleBezier(path, paramAtLength(table, (len * i) / last)).position);
  return catmullRomPath(pts, path.closed);
}

/** More anchors where the line bends, fewer on straights. `count` anchors in total. */
export function adaptivePath(path: BezierPath, count: number, bendWeight = 4): BezierPath {
  const dense = densePath(path, 1024);
  const len = polylineLength(dense);
  // cost per step = length share + bend share
  const cum = [0];
  let totalTurn = 0;
  const turn: number[] = [0];
  for (let i = 1; i < dense.length; i++) {
    let t = 0;
    if (i < dense.length - 1) {
      const a = normalize(sub(dense[i], dense[i - 1]));
      const b = normalize(sub(dense[i + 1], dense[i]));
      t = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
    }
    turn.push(t);
    totalTurn += t;
  }
  for (let i = 1; i < dense.length; i++) {
    const seg = distance(dense[i], dense[i - 1]) / Math.max(1e-9, len);
    const bend = totalTurn > 1e-9 ? turn[i] / totalTurn : 0;
    cum.push(cum[i - 1] + seg + bendWeight * bend);
  }
  const total = cum[cum.length - 1];
  const n = Math.max(2, Math.round(count));
  const pts: Vec3[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    pts.push(dense[Math.min(dense.length - 1, cum[j + 1] - target < target - cum[j] ? j + 1 : j)]);
  }
  return catmullRomPath(dedupePoints(pts), path.closed);
}

// ---------------------------------------------------------------------------- by time / restore

/** One anchor per `intervalMs` of the original gesture (keeps the rhythm of the hand). */
export function byTimePath(points: readonly Vec3[], times: readonly number[], intervalMs: number): BezierPath {
  if (points.length < 2) return catmullRomPath([...points]);
  const step = Math.max(1, intervalMs);
  const out: Vec3[] = [points[0]];
  let next = times[0] + step;
  for (let i = 1; i < points.length - 1; i++) {
    if (times[i] >= next) {
      out.push(points[i]);
      next = times[i] + step;
    }
  }
  out.push(points[points.length - 1]);
  return catmullRomPath(dedupePoints(out));
}

/** Back to the raw recording: an anchor at every raw sample with auto handles. */
export function restoreRawPath(points: readonly Vec3[]): BezierPath {
  return catmullRomPath(dedupePoints(points));
}

/** Max distance from reference points to a path (dense search). */
export function deviation(reference: readonly Vec3[], path: BezierPath): number {
  const dense = densePath(path, Math.min(4096, Math.max(256, reference.length * 2)));
  let worst = 0;
  for (const p of reference) {
    let best = Infinity;
    for (let i = 1; i < dense.length; i++) best = Math.min(best, pointSegmentDistance(p, dense[i - 1], dense[i]));
    worst = Math.max(worst, best);
  }
  return worst;
}

export { measureMaxError, BEZIER_STRIDE };

// ---------------------------------------------------------------------------- channel remapping

/** The part of a channel curve between u = a and u = b, remapped to 0..1. */
export function sliceCurve1D(c: Curve1D, a: number, b: number): Curve1D {
  if (!c.keys.length) return { ...c, keys: [] };
  const span = b - a;
  if (span <= 1e-9) {
    const v = evaluateCurve1D(c, a);
    return { ...c, keys: [[0, v], [1, v]] };
  }
  const slopes = resolveSlopes(c.keys);
  const keys: CurveKey[] = [[0, evaluateCurve1D(c, a, slopes), slopeAt(c, a) * span, slopeAt(c, a) * span]];
  c.keys.forEach((k, i) => {
    if (k[0] > a + 1e-9 && k[0] < b - 1e-9) keys.push([(k[0] - a) / span, k[1], slopes.inS[i] * span, slopes.outS[i] * span]);
  });
  keys.push([1, evaluateCurve1D(c, b, slopes), slopeAt(c, b) * span, slopeAt(c, b) * span]);
  return { ...c, keys };
}

function slopeAt(c: Curve1D, x: number): number {
  const h = 1e-4;
  return (evaluateCurve1D(c, Math.min(1, x + h)) - evaluateCurve1D(c, Math.max(0, x - h))) / (Math.min(1, x + h) - Math.max(0, x - h));
}

/** Join two channel curves: `first` covers u 0..split, `second` covers split..1. */
export function concatCurves1D(first: Curve1D | undefined, second: Curve1D | undefined, split: number, neutral = 0): Curve1D {
  const f = first?.keys.length ? first : { keys: [[0, neutral], [1, neutral]] as CurveKey[] };
  const s = second?.keys.length ? second : { keys: [[0, neutral], [1, neutral]] as CurveKey[] };
  const fs = resolveSlopes(f.keys), ss = resolveSlopes(s.keys);
  const a = Math.max(1e-6, split), b = Math.max(1e-6, 1 - split);
  const keys: CurveKey[] = [];
  f.keys.forEach((k, i) => keys.push([k[0] * a, k[1], fs.inS[i] / a, fs.outS[i] / a]));
  s.keys.forEach((k, i) => {
    const x = split + k[0] * b;
    if (keys.length && Math.abs(keys[keys.length - 1][0] - x) < 1e-9) keys[keys.length - 1][3] = ss.outS[i] / b;
    else keys.push([x, k[1], ss.inS[i] / b, ss.outS[i] / b]);
  });
  return { interp: first?.interp ?? second?.interp, keys };
}

/** Reverse a channel curve (u -> 1 - u). */
export function reverseCurve1D(c: Curve1D): Curve1D {
  const slopes = resolveSlopes(c.keys);
  const keys: CurveKey[] = c.keys.map((k, i) => [1 - k[0], k[1], -slopes.outS[i], -slopes.inS[i]] as CurveKey).reverse();
  return { ...c, keys };
}

/** Apply `fn` to every channel curve of a record. */
export function mapChannels(channels: Record<string, Curve1D>, fn: (c: Curve1D, id: string) => Curve1D): Record<string, Curve1D> {
  const out: Record<string, Curve1D> = {};
  for (const [id, c] of Object.entries(channels)) out[id] = fn(c, id);
  return out;
}
