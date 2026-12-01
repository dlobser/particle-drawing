/**
 * Arc-length parameterisation of Bezier paths.
 * A table of (segment parameter -> cumulative length) is built by dense sampling, then
 * inverted with binary search plus linear interpolation.
 */
import { type BezierPath, cubicDerivative, cubicPoint, segmentControls, segmentCount, anchorCount, getAnchor } from './bezier';
import { type Vec3, normalize, sub } from './vec3';

export interface ArcLengthTable {
  /** Path parameter u (segment-uniform, 0..1) at each table entry. */
  params: Float64Array;
  /** Cumulative length at each entry. lengths[0] = 0. */
  lengths: Float64Array;
  total: number;
}

export function buildArcLengthTable(p: BezierPath, stepsPerSegment = 32): ArcLengthTable {
  const segs = segmentCount(p);
  const n = Math.max(1, segs * stepsPerSegment);
  const params = new Float64Array(n + 1);
  const lengths = new Float64Array(n + 1);
  if (segs === 0) return { params, lengths, total: 0 };
  let prev = getAnchor(p, 0);
  let acc = 0;
  for (let s = 0; s < segs; s++) {
    const c = segmentControls(p, s);
    for (let k = 1; k <= stepsPerSegment; k++) {
      const idx = s * stepsPerSegment + k;
      const pt = cubicPoint(c, k / stepsPerSegment);
      acc += Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]);
      params[idx] = idx / n;
      lengths[idx] = acc;
      prev = pt;
    }
  }
  return { params, lengths, total: acc };
}

/** Path parameter u at arc length s (clamped). */
export function paramAtLength(table: ArcLengthTable, s: number): number {
  const { lengths, params, total } = table;
  if (total <= 0) return 0;
  if (s <= 0) return 0;
  if (s >= total) return 1;
  let lo = 0, hi = lengths.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lengths[mid] < s) lo = mid; else hi = mid;
  }
  const span = lengths[hi] - lengths[lo];
  const f = span > 0 ? (s - lengths[lo]) / span : 0;
  return params[lo] + (params[hi] - params[lo]) * f;
}

export interface ResampledCurve {
  count: number;
  length: number;
  /** xyz per sample. */
  positions: Float32Array;
  /** unit tangent xyz per sample. */
  tangents: Float32Array;
}

/** Evaluate position + tangent at a segment-uniform parameter. */
function evalAt(p: BezierPath, u: number): { pos: Vec3; tan: Vec3 } {
  const segs = segmentCount(p);
  const x = Math.min(Math.max(u, 0), 1) * segs;
  const i = Math.min(Math.floor(x), segs - 1);
  const t = x - i;
  const c = segmentControls(p, i);
  let d = cubicDerivative(c, t);
  if (Math.hypot(d[0], d[1], d[2]) < 1e-9) d = sub(c[3], c[0]);
  return { pos: cubicPoint(c, t), tan: normalize(d) };
}

/** Sample `count` points evenly spaced by arc length (count >= 2). */
export function resampleByArcLength(p: BezierPath, count: number, table = buildArcLengthTable(p)): ResampledCurve {
  const n = Math.max(2, Math.floor(count));
  const positions = new Float32Array(n * 3);
  const tangents = new Float32Array(n * 3);
  if (segmentCount(p) === 0) {
    const a = anchorCount(p) ? getAnchor(p, 0) : ([0, 0, 0] as Vec3);
    for (let i = 0; i < n; i++) {
      positions.set(a, i * 3);
      tangents.set([1, 0, 0], i * 3);
    }
    return { count: n, length: 0, positions, tangents };
  }
  for (let i = 0; i < n; i++) {
    const s = (table.total * i) / (n - 1);
    const { pos, tan } = evalAt(p, paramAtLength(table, s));
    positions.set(pos, i * 3);
    tangents.set(tan, i * 3);
  }
  return { count: n, length: table.total, positions, tangents };
}

/** Length of a polyline given as Vec3 points. */
export function polylineLength(pts: readonly Vec3[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) {
    l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  }
  return l;
}

/** Cumulative normalised arc length (0..1) for each polyline point. */
export function polylineArcParams(pts: readonly Vec3[]): number[] {
  const out = new Array<number>(pts.length).fill(0);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    out[i] = acc;
  }
  if (acc > 0) for (let i = 0; i < out.length; i++) out[i] /= acc;
  else for (let i = 0; i < out.length; i++) out[i] = pts.length > 1 ? i / (pts.length - 1) : 0;
  return out;
}
