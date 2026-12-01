/**
 * Cubic Bezier paths. A path stores, per anchor, 9 numbers:
 * anchor xyz, handleIn xyz, handleOut xyz (absolute positions), matching the file format
 * ("anchor, in, out as xyz", stride 36 bytes). Segment i runs anchor_i -> out_i -> in_{i+1} -> anchor_{i+1}.
 */
import { type Vec3, normalize, sub } from './vec3';

export const BEZIER_STRIDE = 9;

export interface BezierPath {
  closed: boolean;
  /** Flat: [ax,ay,az, inx,iny,inz, outx,outy,outz] per anchor. */
  points: number[];
}

export const anchorCount = (p: BezierPath) => Math.floor(p.points.length / BEZIER_STRIDE);

export function segmentCount(p: BezierPath): number {
  const n = anchorCount(p);
  if (n < 2) return 0;
  return p.closed ? n : n - 1;
}

const read = (pts: number[], i: number, o: number): Vec3 => {
  const b = i * BEZIER_STRIDE + o;
  return [pts[b], pts[b + 1], pts[b + 2]];
};
export const getAnchor = (p: BezierPath, i: number) => read(p.points, i, 0);
export const getHandleIn = (p: BezierPath, i: number) => read(p.points, i, 3);
export const getHandleOut = (p: BezierPath, i: number) => read(p.points, i, 6);

/** The four control points of segment i. */
export function segmentControls(p: BezierPath, i: number): [Vec3, Vec3, Vec3, Vec3] {
  const n = anchorCount(p);
  const j = (i + 1) % n;
  return [getAnchor(p, i), getHandleOut(p, i), getHandleIn(p, j), getAnchor(p, j)];
}

export function cubicPoint(c: readonly Vec3[], t: number): Vec3 {
  const mt = 1 - t;
  const a = mt * mt * mt, b = 3 * mt * mt * t, d = 3 * mt * t * t, e = t * t * t;
  return [
    a * c[0][0] + b * c[1][0] + d * c[2][0] + e * c[3][0],
    a * c[0][1] + b * c[1][1] + d * c[2][1] + e * c[3][1],
    a * c[0][2] + b * c[1][2] + d * c[2][2] + e * c[3][2],
  ];
}

/** First derivative of a cubic at t. */
export function cubicDerivative(c: readonly Vec3[], t: number): Vec3 {
  const mt = 1 - t;
  const a = 3 * mt * mt, b = 6 * mt * t, d = 3 * t * t;
  const out: Vec3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] = a * (c[1][k] - c[0][k]) + b * (c[2][k] - c[1][k]) + d * (c[3][k] - c[2][k]);
  }
  return out;
}

/** Second derivative of a cubic at t. */
export function cubicSecondDerivative(c: readonly Vec3[], t: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] = 6 * (1 - t) * (c[2][k] - 2 * c[1][k] + c[0][k]) + 6 * t * (c[3][k] - 2 * c[2][k] + c[1][k]);
  }
  return out;
}

export interface CurveSample {
  position: Vec3;
  tangent: Vec3;
}

/**
 * Evaluate the path at parameter u in [0,1], where u is uniform per segment
 * (u * segmentCount selects the segment). Use arcLength.ts for length-uniform sampling.
 */
export function sampleBezier(p: BezierPath, u: number): CurveSample {
  const segs = segmentCount(p);
  if (segs === 0) {
    const a = anchorCount(p) ? getAnchor(p, 0) : ([0, 0, 0] as Vec3);
    return { position: a, tangent: [1, 0, 0] };
  }
  const x = Math.min(Math.max(u, 0), 1) * segs;
  const i = Math.min(Math.floor(x), segs - 1);
  const t = x - i;
  const c = segmentControls(p, i);
  let d = cubicDerivative(c, t);
  // Degenerate handles give a zero derivative at the ends; fall back to the chord.
  if (Math.hypot(d[0], d[1], d[2]) < 1e-9) d = sub(c[3], c[0]);
  return { position: cubicPoint(c, t), tangent: normalize(d) };
}

/** Build a path from anchors with explicit handles. */
export function makePath(anchors: { a: Vec3; in: Vec3; out: Vec3 }[], closed = false): BezierPath {
  const points: number[] = [];
  for (const k of anchors) points.push(...k.a, ...k.in, ...k.out);
  return { closed, points };
}

/** Straight polyline as a Bezier path (handles at thirds), handy for tests and shape helpers. */
export function pathFromPolyline(pts: Vec3[], closed = false): BezierPath {
  const n = pts.length;
  const anchors = pts.map((a, i) => {
    const prev = i > 0 ? pts[i - 1] : closed ? pts[n - 1] : a;
    const next = i < n - 1 ? pts[i + 1] : closed ? pts[0] : a;
    const inH: Vec3 = [a[0] + (prev[0] - a[0]) / 3, a[1] + (prev[1] - a[1]) / 3, a[2] + (prev[2] - a[2]) / 3];
    const outH: Vec3 = [a[0] + (next[0] - a[0]) / 3, a[1] + (next[1] - a[1]) / 3, a[2] + (next[2] - a[2]) / 3];
    return { a, in: inH, out: outH };
  });
  return makePath(anchors, closed);
}

/** Axis-aligned bounds of the control polygon (contains the curve). */
export function controlBounds(p: BezierPath): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.points.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p.points[i + k]);
      max[k] = Math.max(max[k], p.points[i + k]);
    }
  }
  return { min, max };
}
