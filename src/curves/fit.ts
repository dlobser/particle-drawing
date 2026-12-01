/**
 * Schneider curve fitting ("An Algorithm for Automatically Fitting Digitized Curves",
 * Graphics Gems, 1990), extended to 3D points and corner splitting.
 * Input: raw samples. Output: a Bezier path whose max deviation from the samples is <= tolerance
 * (best effort; degenerate input can exceed it slightly).
 */
import { type BezierPath, cubicDerivative, cubicPoint, cubicSecondDerivative } from './bezier';
import { type Vec3, add, distance, dot, normalize, scale, sub } from './vec3';

export interface FitOptions {
  /** Max distance (units) the fitted curve may stray from the samples. Default 0.5. */
  tolerance?: number;
  /** Turns sharper than this (degrees) become corner anchors. Default 60. 180 disables. */
  cornerAngleDeg?: number;
  /** Newton reparameterisation iterations per attempt. Default 4. */
  maxIterations?: number;
}

type Cubic = [Vec3, Vec3, Vec3, Vec3];

export interface FitResult {
  path: BezierPath;
  /** Indices into the de-duplicated input where anchors were placed. */
  segments: Cubic[];
  maxError: number;
}

/** Remove consecutive duplicates (zero-length steps break tangent estimation). */
export function dedupePoints(pts: readonly Vec3[], eps = 1e-6): Vec3[] {
  const out: Vec3[] = [];
  for (const p of pts) {
    if (!out.length || distance(out[out.length - 1], p) > eps) out.push([p[0], p[1], p[2]]);
  }
  return out;
}

/** Indices of interior points whose turning angle exceeds cornerAngleDeg. */
export function findCorners(pts: readonly Vec3[], cornerAngleDeg: number, window = 2): number[] {
  if (cornerAngleDeg >= 180) return [];
  const cosLimit = Math.cos((cornerAngleDeg * Math.PI) / 180);
  const out: number[] = [];
  for (let i = window; i < pts.length - window; i++) {
    const a = normalize(sub(pts[i], pts[i - window]));
    const b = normalize(sub(pts[i + window], pts[i]));
    // dot(a,b) is cos of the turn. A turn sharper than the limit is a corner.
    if (dot(a, b) < cosLimit) {
      // keep the sharpest point in a cluster
      const last = out[out.length - 1];
      if (last !== undefined && i - last <= window) {
        const prevTurn = turnCos(pts, last, window);
        if (dot(a, b) < prevTurn) out[out.length - 1] = i;
      } else out.push(i);
    }
  }
  return out;
}

function turnCos(pts: readonly Vec3[], i: number, w: number): number {
  return dot(normalize(sub(pts[i], pts[i - w])), normalize(sub(pts[i + w], pts[i])));
}

export function fitBezierPath(input: readonly Vec3[], opts: FitOptions = {}): FitResult {
  const tolerance = Math.max(1e-6, opts.tolerance ?? 0.5);
  const maxIter = opts.maxIterations ?? 4;
  const pts = dedupePoints(input);
  if (pts.length === 0) return { path: { closed: false, points: [] }, segments: [], maxError: 0 };
  if (pts.length === 1) {
    const p = pts[0];
    return { path: { closed: false, points: [...p, ...p, ...p] }, segments: [], maxError: 0 };
  }
  const corners = findCorners(pts, opts.cornerAngleDeg ?? 60);
  const breaks = [0, ...corners, pts.length - 1];
  const segments: Cubic[] = [];
  for (let b = 0; b < breaks.length - 1; b++) {
    const first = breaks[b], last = breaks[b + 1];
    if (last <= first) continue;
    const t1 = leftTangent(pts, first, last);
    const t2 = rightTangent(pts, first, last);
    fitCubic(pts, first, last, t1, t2, tolerance, maxIter, segments);
  }
  const path = assemble(segments);
  return { path, segments, maxError: measureMaxError(pts, segments) };
}

function leftTangent(d: Vec3[], first: number, last: number): Vec3 {
  // Use a point a little way in for robustness against jitter at the very start.
  const k = Math.min(first + 2, last);
  return normalize(sub(d[k], d[first]));
}
function rightTangent(d: Vec3[], first: number, last: number): Vec3 {
  const k = Math.max(last - 2, first);
  return normalize(sub(d[k], d[last]));
}

function fitCubic(d: Vec3[], first: number, last: number, t1: Vec3, t2: Vec3, tol: number, maxIter: number, out: Cubic[]): void {
  const nPts = last - first + 1;
  if (nPts === 2) {
    const dist = distance(d[first], d[last]) / 3;
    out.push([d[first], add(d[first], scale(t1, dist)), add(d[last], scale(t2, dist)), d[last]]);
    return;
  }
  let u = chordLengthParameterize(d, first, last);
  let bez = generateBezier(d, first, last, u, t1, t2);
  let { maxError, splitPoint } = computeMaxError(d, first, last, bez, u);
  if (maxError < tol) {
    out.push(bez);
    return;
  }
  if (maxError < tol * 4) {
    for (let i = 0; i < maxIter; i++) {
      const uPrime = reparameterize(d, first, last, u, bez);
      bez = generateBezier(d, first, last, uPrime, t1, t2);
      const r = computeMaxError(d, first, last, bez, uPrime);
      maxError = r.maxError;
      splitPoint = r.splitPoint;
      if (maxError < tol) {
        out.push(bez);
        return;
      }
      u = uPrime;
    }
  }
  // Split at the point of max error and fit each side.
  splitPoint = Math.min(Math.max(splitPoint, first + 1), last - 1);
  let tc = normalize(sub(d[splitPoint - 1], d[splitPoint + 1]));
  if (!isFinite(tc[0])) tc = normalize(sub(d[first], d[last]));
  fitCubic(d, first, splitPoint, t1, tc, tol, maxIter, out);
  fitCubic(d, splitPoint, last, scale(tc, -1), t2, tol, maxIter, out);
}

function chordLengthParameterize(d: Vec3[], first: number, last: number): number[] {
  const u = [0];
  for (let i = first + 1; i <= last; i++) u.push(u[u.length - 1] + distance(d[i], d[i - 1]));
  const total = u[u.length - 1];
  return u.map((x) => (total > 0 ? x / total : 0));
}

function generateBezier(d: Vec3[], first: number, last: number, u: number[], t1: Vec3, t2: Vec3): Cubic {
  const p0 = d[first], p3 = d[last];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < u.length; i++) {
    const t = u[i], mt = 1 - t;
    const b0 = mt * mt * mt, b1 = 3 * t * mt * mt, b2 = 3 * t * t * mt, b3 = t * t * t;
    const a1 = scale(t1, b1), a2 = scale(t2, b2);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const tmp = sub(d[first + i], add(scale(p0, b0 + b1), scale(p3, b2 + b3)));
    x0 += dot(a1, tmp);
    x1 += dot(a2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  let alphaL = 0, alphaR = 0;
  if (Math.abs(det) > 1e-12) {
    alphaL = (x0 * c11 - x1 * c01) / det;
    alphaR = (c00 * x1 - c01 * x0) / det;
  }
  const segLength = distance(p0, p3);
  const eps = 1e-6 * segLength;
  // Fall back to the Wu/Barsky heuristic when the least-squares answer is degenerate.
  if (!(alphaL > eps) || !(alphaR > eps) || alphaL > segLength * 4 || alphaR > segLength * 4) {
    const dist = segLength / 3;
    return [p0, add(p0, scale(t1, dist)), add(p3, scale(t2, dist)), p3];
  }
  return [p0, add(p0, scale(t1, alphaL)), add(p3, scale(t2, alphaR)), p3];
}

function reparameterize(d: Vec3[], first: number, last: number, u: number[], bez: Cubic): number[] {
  return u.map((t, i) => newtonRoot(bez, d[first + i], t));
}

function newtonRoot(q: Cubic, p: Vec3, t: number): number {
  const qt = cubicPoint(q, t);
  const q1 = cubicDerivative(q, t);
  const q2 = cubicSecondDerivative(q, t);
  const diff = sub(qt, p);
  const num = dot(diff, q1);
  const den = dot(q1, q1) + dot(diff, q2);
  if (Math.abs(den) < 1e-12) return t;
  const r = t - num / den;
  return Math.min(1, Math.max(0, r));
}

function computeMaxError(d: Vec3[], first: number, last: number, bez: Cubic, u: number[]) {
  let maxError = 0;
  let splitPoint = Math.floor((last - first + 1) / 2) + first;
  for (let i = first + 1; i < last; i++) {
    const e = distance(cubicPoint(bez, u[i - first]), d[i]);
    if (e >= maxError) {
      maxError = e;
      splitPoint = i;
    }
  }
  return { maxError, splitPoint };
}

function assemble(segs: Cubic[]): BezierPath {
  if (!segs.length) return { closed: false, points: [] };
  const pts: number[] = [];
  const push = (a: Vec3, i: Vec3, o: Vec3) => pts.push(a[0], a[1], a[2], i[0], i[1], i[2], o[0], o[1], o[2]);
  push(segs[0][0], segs[0][0], segs[0][1]);
  for (let k = 0; k < segs.length; k++) {
    const next = segs[k + 1];
    push(segs[k][3], segs[k][2], next ? next[1] : segs[k][3]);
  }
  return { closed: false, points: pts };
}

/** Max distance from each sample to the nearest point on the fitted segments (dense search). */
export function measureMaxError(pts: readonly Vec3[], segs: readonly Cubic[], steps = 64): number {
  if (!segs.length) return 0;
  const dense: Vec3[] = [];
  for (const c of segs) for (let k = 0; k <= steps; k++) dense.push(cubicPoint(c, k / steps));
  let worst = 0;
  for (const p of pts) {
    let best = Infinity;
    for (let i = 1; i < dense.length; i++) best = Math.min(best, pointSegmentDistance(p, dense[i - 1], dense[i]));
    worst = Math.max(worst, best);
  }
  return worst;
}

export function pointSegmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2)) : 0;
  return distance(p, add(a, scale(ab, t)));
}

