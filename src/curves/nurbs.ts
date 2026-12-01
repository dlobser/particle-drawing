/**
 * NURBS curves (spec "curves": cvs[], weights[], knots[], degree 1/2/3/5, closed).
 *
 * Representation: a plain NURBS over the domain [knots[p], knots[m]] (m = cv count, p = degree).
 * `wrap` is the number of trailing CVs that mirror the first ones (periodic closed curves wrap p
 * CVs; a closed clamped curve wraps 1, its last CV equals the first). Editing helpers keep the
 * mirrored CVs in sync, and only the first `count - wrap` CVs are shown to the user.
 *
 * Algorithms follow Piegl & Tiller, "The NURBS Book": FindSpan (A2.1), BasisFuns (A2.2),
 * DersBasisFuns (A2.3), CurveKnotIns (A5.1), least-squares approximation (9.4.1).
 */
import { type BezierPath, BEZIER_STRIDE, anchorCount, segmentControls, segmentCount } from './bezier';
import type { CurveSample } from './bezier';
import { fitBezierPath } from './fit';
import { type Vec3, normalize } from './vec3';

export interface NurbsCurve {
  degree: number;
  /** Flat xyz per control vertex (wrapped CVs included). */
  cvs: number[];
  /** One per CV; omitted = all 1 (non-rational). */
  weights?: number[];
  /** Length = cvCount + degree + 1. */
  knots: number[];
  closed: boolean;
  /** Trailing CVs that duplicate leading ones (closed curves). Default 0. */
  wrap?: number;
}

export const NURBS_DEGREES = [1, 2, 3, 5] as const;

export const cvCount = (c: NurbsCurve) => Math.floor(c.cvs.length / 3);
/** CVs the user edits (wrapped duplicates excluded). */
export const editableCvCount = (c: NurbsCurve) => cvCount(c) - (c.wrap ?? 0);
export const getCv = (c: NurbsCurve, i: number): Vec3 => [c.cvs[i * 3], c.cvs[i * 3 + 1], c.cvs[i * 3 + 2]];
export const weightOf = (c: NurbsCurve, i: number) => c.weights?.[i] ?? 1;

export function isRational(c: NurbsCurve, eps = 1e-9): boolean {
  if (!c.weights?.length) return false;
  const w0 = c.weights[0];
  return c.weights.some((w) => Math.abs(w - w0) > eps);
}

/** Domain [a, b] of the curve parameter. */
export function nurbsDomain(c: NurbsCurve): [number, number] {
  const p = c.degree;
  return [c.knots[p], c.knots[cvCount(c)]];
}

/** Set CV i (and its wrapped mirror). */
export function setCv(c: NurbsCurve, i: number, v: Vec3): void {
  const n = cvCount(c), w = c.wrap ?? 0, base = n - w;
  const write = (k: number) => {
    c.cvs[k * 3] = v[0];
    c.cvs[k * 3 + 1] = v[1];
    c.cvs[k * 3 + 2] = v[2];
  };
  write(i);
  if (w > 0) {
    if (i < w) write(i + base);
    else if (i >= base) write(i - base);
  }
}

// ---------------------------------------------------------------------------- basis

export function findSpan(n: number, p: number, u: number, U: readonly number[]): number {
  // n = last CV index
  if (u >= U[n + 1]) {
    let k = n;
    while (k > p && U[k] >= U[n + 1]) k--;
    return k;
  }
  if (u <= U[p]) {
    let k = p;
    while (k < n && U[k + 1] <= U[p]) k++;
    return k;
  }
  let lo = p, hi = n + 1;
  let mid = (lo + hi) >> 1;
  while (u < U[mid] || u >= U[mid + 1]) {
    if (u < U[mid]) hi = mid;
    else lo = mid;
    mid = (lo + hi) >> 1;
  }
  return mid;
}

/** Basis functions and first derivatives N[k][0..p] (k = 0 value, 1 derivative). */
export function dersBasisFuns(i: number, u: number, p: number, U: readonly number[], nd = 1): number[][] {
  const ndu: number[][] = Array.from({ length: p + 1 }, () => new Array(p + 1).fill(0));
  const left = new Array(p + 1).fill(0), right = new Array(p + 1).fill(0);
  ndu[0][0] = 1;
  for (let j = 1; j <= p; j++) {
    left[j] = u - U[i + 1 - j];
    right[j] = U[i + j] - u;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      ndu[j][r] = right[r + 1] + left[j - r];
      const temp = ndu[j][r] !== 0 ? ndu[r][j - 1] / ndu[j][r] : 0;
      ndu[r][j] = saved + right[r + 1] * temp;
      saved = left[j - r] * temp;
    }
    ndu[j][j] = saved;
  }
  const ders: number[][] = Array.from({ length: nd + 1 }, () => new Array(p + 1).fill(0));
  for (let j = 0; j <= p; j++) ders[0][j] = ndu[j][p];
  const a = [new Array(p + 1).fill(0), new Array(p + 1).fill(0)];
  for (let r = 0; r <= p; r++) {
    let s1 = 0, s2 = 1;
    a[0][0] = 1;
    for (let k = 1; k <= nd; k++) {
      let d = 0;
      const rk = r - k, pk = p - k;
      if (r >= k) {
        a[s2][0] = ndu[pk + 1][rk] !== 0 ? a[s1][0] / ndu[pk + 1][rk] : 0;
        d = a[s2][0] * ndu[rk][pk];
      }
      const j1 = rk >= -1 ? 1 : -rk;
      const j2 = r - 1 <= pk ? k - 1 : p - r;
      for (let j = j1; j <= j2; j++) {
        a[s2][j] = ndu[pk + 1][rk + j] !== 0 ? (a[s1][j] - a[s1][j - 1]) / ndu[pk + 1][rk + j] : 0;
        d += a[s2][j] * ndu[rk + j][pk];
      }
      if (r <= pk) {
        a[s2][k] = ndu[pk + 1][r] !== 0 ? -a[s1][k - 1] / ndu[pk + 1][r] : 0;
        d += a[s2][k] * ndu[r][pk];
      }
      ders[k][r] = d;
      const t = s1;
      s1 = s2;
      s2 = t;
    }
  }
  let r = p;
  for (let k = 1; k <= nd; k++) {
    for (let j = 0; j <= p; j++) ders[k][j] *= r;
    r *= p - k;
  }
  return ders;
}

// ---------------------------------------------------------------------------- evaluation

/** Point and first derivative at a domain parameter t. */
export function nurbsDerivs(c: NurbsCurve, t: number): { point: Vec3; deriv: Vec3 } {
  const n = cvCount(c) - 1, p = c.degree;
  const [a, b] = nurbsDomain(c);
  const u = Math.min(Math.max(t, a), b);
  const span = findSpan(n, p, u, c.knots);
  const N = dersBasisFuns(span, u, p, c.knots, 1);
  const A = [0, 0, 0], dA = [0, 0, 0];
  let w = 0, dw = 0;
  for (let j = 0; j <= p; j++) {
    const k = span - p + j;
    const wk = weightOf(c, k);
    for (let d = 0; d < 3; d++) {
      A[d] += N[0][j] * wk * c.cvs[k * 3 + d];
      dA[d] += N[1][j] * wk * c.cvs[k * 3 + d];
    }
    w += N[0][j] * wk;
    dw += N[1][j] * wk;
  }
  const point: Vec3 = [A[0] / w, A[1] / w, A[2] / w];
  const deriv: Vec3 = [(dA[0] - dw * point[0]) / w, (dA[1] - dw * point[1]) / w, (dA[2] - dw * point[2]) / w];
  return { point, deriv };
}

export function nurbsPoint(c: NurbsCurve, t: number): Vec3 {
  return nurbsDerivs(c, t).point;
}

/** Same contract as sampleBezier: u in [0,1] over the parameter domain. */
export function sampleNurbs(c: NurbsCurve, u: number): CurveSample {
  if (cvCount(c) < 2) {
    const a = cvCount(c) ? getCv(c, 0) : ([0, 0, 0] as Vec3);
    return { position: a, tangent: [1, 0, 0] };
  }
  const [a, b] = nurbsDomain(c);
  const t = a + (b - a) * Math.min(Math.max(u, 0), 1);
  const { point, deriv } = nurbsDerivs(c, t);
  let d = deriv;
  if (Math.hypot(d[0], d[1], d[2]) < 1e-9) {
    const e = (b - a) * 1e-4;
    const q = nurbsPoint(c, Math.min(b, t + e)), r = nurbsPoint(c, Math.max(a, t - e));
    d = [q[0] - r[0], q[1] - r[1], q[2] - r[2]];
  }
  return { position: point, tangent: normalize(d) };
}

// ---------------------------------------------------------------------------- construction

/** Clamped uniform knot vector for `count` CVs, domain [0, count - p]. */
export function clampedUniformKnots(count: number, p: number): number[] {
  const spans = count - p;
  const U: number[] = [];
  for (let i = 0; i <= p; i++) U.push(0);
  for (let i = 1; i < spans; i++) U.push(i);
  for (let i = 0; i <= p; i++) U.push(spans);
  return U;
}

/** Clamped NURBS with the given control vertices. Degree is reduced if there are too few CVs. */
export function nurbsFromCvs(cvs: readonly Vec3[], degree = 3, closed = false): NurbsCurve {
  if (closed && cvs.length >= 3) return periodicNurbs(cvs, degree);
  const p = Math.max(1, Math.min(degree, cvs.length - 1));
  return { degree: p, cvs: cvs.flatMap((v) => [v[0], v[1], v[2]]), knots: clampedUniformKnots(cvs.length, p), closed: false };
}

/** Smooth closed (periodic) uniform NURBS: the first p CVs are wrapped onto the end. */
export function periodicNurbs(cvs: readonly Vec3[], degree = 3): NurbsCurve {
  const n = cvs.length;
  const p = Math.max(1, Math.min(degree, n - 1));
  const all = [...cvs, ...cvs.slice(0, p)];
  const m = all.length;
  const knots: number[] = [];
  for (let i = 0; i < m + p + 1; i++) knots.push(i - p);
  return { degree: p, cvs: all.flatMap((v) => [v[0], v[1], v[2]]), knots, closed: true, wrap: p };
}

/**
 * Exact Bezier -> NURBS: a cubic with triple interior knots at each anchor (spec "curves").
 * Closed paths become clamped closed curves (last CV = first, wrap 1).
 */
export function bezierToNurbs(path: BezierPath): NurbsCurve {
  const segs = segmentCount(path);
  if (segs === 0) {
    const n = anchorCount(path);
    const a = n ? path.points.slice(0, 3) : [0, 0, 0];
    return { degree: 1, cvs: [...a, ...a], knots: [0, 0, 1, 1], closed: false };
  }
  const cvs: number[] = [];
  for (let s = 0; s < segs; s++) {
    const c = segmentControls(path, s);
    if (s === 0) cvs.push(...c[0]);
    cvs.push(...c[1], ...c[2], ...c[3]);
  }
  const knots = [0, 0, 0, 0];
  for (let s = 1; s < segs; s++) knots.push(s, s, s);
  knots.push(segs, segs, segs, segs);
  return { degree: 3, cvs, knots, closed: path.closed, wrap: path.closed ? 1 : 0 };
}

// ---------------------------------------------------------------------------- knot insertion

/** Insert knot t once (shape unchanged). Returns a new curve. Works in homogeneous space. */
export function insertKnot(c: NurbsCurve, t: number): NurbsCurve {
  const p = c.degree, U = c.knots;
  const np = cvCount(c) - 1;
  const k = findSpan(np, p, t, U);
  let s = 0;
  for (const x of U) if (x === t) s++;
  if (s >= p + 1) return { ...c, cvs: [...c.cvs], knots: [...U], weights: c.weights ? [...c.weights] : undefined };
  const Pw = homogeneous(c);
  const Q: number[][] = [];
  for (let i = 0; i <= k - p; i++) Q.push(Pw[i]);
  for (let i = k - p + 1; i <= k - s; i++) {
    const alpha = (t - U[i]) / (U[i + p] - U[i]);
    Q.push(Pw[i].map((v, d) => alpha * v + (1 - alpha) * Pw[i - 1][d]));
  }
  for (let i = k - s; i <= np; i++) Q.push(Pw[i]);
  const knots = [...U.slice(0, k + 1), t, ...U.slice(k + 1)];
  const out = fromHomogeneous(Q, p, knots, c.closed, c.wrap, !!c.weights);
  // A clamped closed curve (wrap 1) keeps first = last CV. Periodic wrapping does not survive
  // insertion, so those become plain closed curves (all CVs editable). Shape is unchanged.
  if (c.wrap && c.wrap !== 1) out.wrap = 0;
  return out;
}

function homogeneous(c: NurbsCurve): number[][] {
  const n = cvCount(c);
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const w = weightOf(c, i);
    out.push([c.cvs[i * 3] * w, c.cvs[i * 3 + 1] * w, c.cvs[i * 3 + 2] * w, w]);
  }
  return out;
}

function fromHomogeneous(Q: number[][], p: number, knots: number[], closed: boolean, wrap: number | undefined, keepWeights: boolean): NurbsCurve {
  const cvs: number[] = [];
  const weights: number[] = [];
  for (const q of Q) {
    cvs.push(q[0] / q[3], q[1] / q[3], q[2] / q[3]);
    weights.push(q[3]);
  }
  const out: NurbsCurve = { degree: p, cvs, knots, closed, wrap };
  if (keepWeights) out.weights = weights;
  return out;
}

// ---------------------------------------------------------------------------- NURBS -> Bezier

export interface ToBezierOptions {
  /** Tolerance (units) for the refit used for rational or degree > 3 curves. Default 0.25. */
  tolerance?: number;
}

/**
 * NURBS -> Bezier. Exact by knot insertion when all weights are equal and degree <= 3 (degree 1
 * and 2 spans are degree-elevated to cubics). Otherwise the curve is sampled and refitted.
 */
export function nurbsToBezier(c: NurbsCurve, opts: ToBezierOptions = {}): { path: BezierPath; exact: boolean } {
  if (cvCount(c) < 2) {
    const a = cvCount(c) ? getCv(c, 0) : ([0, 0, 0] as Vec3);
    return { path: { closed: false, points: [...a, ...a, ...a] }, exact: true };
  }
  if (isRational(c) || c.degree > 3) return { path: refitToBezier(c, opts.tolerance ?? 0.25), exact: false };
  const p = c.degree;
  let cur = c;
  const [a, b] = nurbsDomain(c);
  const targets = new Set<number>([a, b]);
  for (const k of c.knots) if (k > a && k < b) targets.add(k);
  for (const t of targets) {
    for (let guard = 0; guard < p + 1; guard++) {
      let mult = 0;
      for (const x of cur.knots) if (x === t) mult++;
      if (mult >= p) break;
      cur = insertKnot(cur, t);
    }
  }
  // Every knot in the domain now has multiplicity >= p: each non-empty span is one Bezier piece.
  const U = cur.knots;
  const n = cvCount(cur) - 1;
  const pieces: Vec3[][] = [];
  for (let i = p; i <= n; i++) {
    if (!(U[i + 1] > U[i]) || U[i] < a || U[i + 1] > b) continue;
    const ctrl: Vec3[] = [];
    for (let j = i - p; j <= i; j++) ctrl.push(getCv(cur, j));
    pieces.push(elevateToCubic(ctrl));
  }
  return { path: assemblePieces(pieces, c.closed), exact: true };
}

function elevateToCubic(ctrl: Vec3[]): Vec3[] {
  if (ctrl.length === 4) return ctrl;
  if (ctrl.length === 2) {
    const [p0, p1] = ctrl;
    const l = (t: number): Vec3 => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
    return [p0, l(1 / 3), l(2 / 3), p1];
  }
  const [p0, p1, p2] = ctrl;
  const m = (a: Vec3, b: Vec3): Vec3 => [a[0] + (2 / 3) * (b[0] - a[0]), a[1] + (2 / 3) * (b[1] - a[1]), a[2] + (2 / 3) * (b[2] - a[2])];
  return [p0, m(p0, p1), m(p2, p1), p2];
}

function assemblePieces(pieces: Vec3[][], closed: boolean): BezierPath {
  const pts: number[] = [];
  if (!pieces.length) return { closed, points: pts };
  const push = (a: Vec3, i: Vec3, o: Vec3) => pts.push(...a, ...i, ...o);
  if (closed) {
    // anchor k = start of piece k; handle in from the previous piece
    for (let k = 0; k < pieces.length; k++) {
      const prev = pieces[(k - 1 + pieces.length) % pieces.length];
      push(pieces[k][0], prev[2], pieces[k][1]);
    }
    return { closed: true, points: pts };
  }
  push(pieces[0][0], pieces[0][0], pieces[0][1]);
  for (let k = 0; k < pieces.length; k++) {
    const next = pieces[k + 1];
    push(pieces[k][3], pieces[k][2], next ? next[1] : pieces[k][3]);
  }
  return { closed: false, points: pts };
}

/** Sample densely and fit Bezier segments within tolerance. */
export function refitToBezier(c: NurbsCurve, tolerance: number): BezierPath {
  const pts = denseNurbsPoints(c, 64);
  const fit = fitBezierPath(pts, { tolerance, cornerAngleDeg: 180 });
  return { closed: false, points: fit.path.points };
}

export function denseNurbsPoints(c: NurbsCurve, perSpan = 32): Vec3[] {
  const spans = Math.max(1, editableCvCount(c));
  const n = spans * perSpan;
  const out: Vec3[] = [];
  for (let i = 0; i <= n; i++) out.push(sampleNurbs(c, i / n).position);
  return out;
}

// ---------------------------------------------------------------------------- fitting

/** Solve A x = b (dense, partial pivoting). A is modified. */
function solveDense(A: number[][], b: number[][]): number[][] {
  const n = A.length;
  const m = b[0]?.length ?? 0;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    [b[c], b[piv]] = [b[piv], b[c]];
    const d = A[c][c];
    if (Math.abs(d) < 1e-14) continue;
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / d;
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      for (let k = 0; k < m; k++) b[r][k] -= f * b[c][k];
    }
  }
  const x = Array.from({ length: n }, () => new Array(m).fill(0));
  for (let r = n - 1; r >= 0; r--) {
    for (let k = 0; k < m; k++) {
      let s = b[r][k];
      for (let j = r + 1; j < n; j++) s -= A[r][j] * x[j][k];
      x[r][k] = Math.abs(A[r][r]) > 1e-14 ? s / A[r][r] : 0;
    }
  }
  return x;
}

/**
 * Least-squares approximation of points with a clamped NURBS of `count` CVs (ends interpolated).
 * Used for "refit to a smooth NURBS with fewer controls" and for shape-preserving CV deletion.
 */
export function fitNurbs(points: readonly Vec3[], count: number, degree = 3): NurbsCurve {
  const m = points.length - 1;
  const n = Math.max(2, Math.min(count, points.length)) - 1;
  const p = Math.max(1, Math.min(degree, n));
  if (m < 1) return nurbsFromCvs([...points], p);
  // chord-length parameters
  const ub = [0];
  for (let k = 1; k <= m; k++) {
    const a = points[k], b = points[k - 1];
    ub.push(ub[k - 1] + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  }
  const total = ub[m] || 1;
  for (let k = 0; k <= m; k++) ub[k] /= total;
  // knots by averaging (Piegl & Tiller 9.69), domain [0,1]
  const U = new Array(n + p + 2).fill(0);
  for (let i = n + 1; i <= n + p + 1; i++) U[i] = 1;
  const d = (m + 1) / (n - p + 1);
  for (let j = 1; j <= n - p; j++) {
    const i = Math.floor(j * d);
    const alpha = j * d - i;
    U[p + j] = (1 - alpha) * ub[Math.max(0, i - 1)] + alpha * ub[Math.min(m, i)];
  }
  const P: Vec3[] = new Array(n + 1);
  P[0] = [...points[0]];
  P[n] = [...points[m]];
  if (n > 1) {
    const size = n - 1;
    const A = Array.from({ length: size }, () => new Array(size).fill(0));
    const B = Array.from({ length: size }, () => [0, 0, 0]);
    for (let k = 1; k < m; k++) {
      const span = findSpan(n, p, ub[k], U);
      const N = dersBasisFuns(span, ub[k], p, U, 0)[0];
      const row = new Array(n + 1).fill(0);
      for (let j = 0; j <= p; j++) row[span - p + j] = N[j];
      const r: Vec3 = [0, 1, 2].map((c) => points[k][c] - row[0] * points[0][c] - row[n] * points[m][c]) as Vec3;
      for (let i = 1; i < n; i++) {
        if (!row[i]) continue;
        for (let j = 1; j < n; j++) if (row[j]) A[i - 1][j - 1] += row[i] * row[j];
        for (let c = 0; c < 3; c++) B[i - 1][c] += row[i] * r[c];
      }
    }
    for (let i = 0; i < size; i++) A[i][i] += 1e-9; // keep empty rows solvable
    const X = solveDense(A, B);
    for (let i = 1; i < n; i++) P[i] = [X[i - 1][0], X[i - 1][1], X[i - 1][2]];
  }
  return { degree: p, cvs: P.flatMap((v) => [v[0], v[1], v[2]]), knots: U, closed: false };
}

/** Refit a NURBS to a smooth one with `count` CVs (closed curves are kept closed by clamping). */
export function refitNurbs(c: NurbsCurve, count: number, degree = c.degree): NurbsCurve {
  const pts = denseNurbsPoints(c, 24);
  const out = fitNurbs(pts, count, degree);
  if (c.closed) {
    out.closed = true;
    out.wrap = 1;
  }
  return out;
}

/** Refit any Bezier path to a smooth NURBS with fewer controls ("second option" in the spec). */
export function bezierToSmoothNurbs(path: BezierPath, count: number, degree = 3): NurbsCurve {
  const exact = bezierToNurbs(path);
  return refitNurbs(exact, count, degree);
}

// ---------------------------------------------------------------------------- editing

/**
 * Edit-point mode: move the curve point at parameter t to `target` by distributing the offset over
 * the CVs that influence it (minimum-norm solution: dP_i = R_i(t) d / sum R_j(t)^2).
 */
export function moveCurvePoint(c: NurbsCurve, t: number, target: Vec3): NurbsCurve {
  const out: NurbsCurve = { ...c, cvs: [...c.cvs], weights: c.weights ? [...c.weights] : undefined, knots: [...c.knots] };
  const cur = nurbsPoint(c, t);
  const d: Vec3 = [target[0] - cur[0], target[1] - cur[1], target[2] - cur[2]];
  const n = cvCount(c) - 1, p = c.degree;
  const [a, b] = nurbsDomain(c);
  const u = Math.min(Math.max(t, a), b);
  const span = findSpan(n, p, u, c.knots);
  const N = dersBasisFuns(span, u, p, c.knots, 0)[0];
  let wsum = 0;
  for (let j = 0; j <= p; j++) wsum += N[j] * weightOf(c, span - p + j);
  const R = N.map((v, j) => (v * weightOf(c, span - p + j)) / wsum);
  // Wrapped CVs: accumulate the influence of mirrored indices onto the editable one.
  const wrap = c.wrap ?? 0, base = cvCount(c) - wrap;
  const infl = new Map<number, number>();
  for (let j = 0; j <= p; j++) {
    let k = span - p + j;
    if (wrap && k >= base) k -= base;
    infl.set(k, (infl.get(k) ?? 0) + R[j]);
  }
  let s2 = 0;
  for (const v of infl.values()) s2 += v * v;
  if (s2 < 1e-12) return out;
  for (const [k, r] of infl) {
    const f = r / s2;
    const cv = getCv(out, k);
    setCv(out, k, [cv[0] + d[0] * f, cv[1] + d[1] * f, cv[2] + d[2] * f]);
  }
  return out;
}

/** Closest parameter on the curve to a point (dense search + Newton polish). */
export function closestParam(c: NurbsCurve, q: Vec3, steps = 200): number {
  const [a, b] = nurbsDomain(c);
  let best = a, bd = Infinity;
  for (let i = 0; i <= steps; i++) {
    const t = a + ((b - a) * i) / steps;
    const p = nurbsPoint(c, t);
    const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  for (let it = 0; it < 5; it++) {
    const { point, deriv } = nurbsDerivs(c, best);
    const diff = [point[0] - q[0], point[1] - q[1], point[2] - q[2]];
    const den = deriv[0] ** 2 + deriv[1] ** 2 + deriv[2] ** 2;
    if (den < 1e-12) break;
    best = Math.min(b, Math.max(a, best - (diff[0] * deriv[0] + diff[1] * deriv[1] + diff[2] * deriv[2]) / den));
  }
  return best;
}

/** Change degree (1, 2, 3 or 5) keeping the CVs (shape changes, as in other DCC tools). */
export function setNurbsDegree(c: NurbsCurve, degree: number): NurbsCurve {
  const n = editableCvCount(c);
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i++) pts.push(getCv(c, i));
  if (c.closed) return periodicNurbs(pts, degree);
  return nurbsFromCvs(pts, degree, false);
}

/** Reverse direction (shape unchanged). */
export function reverseNurbs(c: NurbsCurve): NurbsCurve {
  const n = cvCount(c);
  if (c.wrap && c.wrap > 1) {
    const pts: Vec3[] = [];
    for (let i = editableCvCount(c) - 1; i >= 0; i--) pts.push(getCv(c, i));
    return periodicNurbs(pts, c.degree);
  }
  const cvs: number[] = [];
  for (let i = n - 1; i >= 0; i--) cvs.push(...getCv(c, i));
  const last = c.knots[c.knots.length - 1], first = c.knots[0];
  const knots = c.knots.map((k) => first + last - k).reverse();
  return { ...c, cvs, knots, weights: c.weights ? [...c.weights].reverse() : undefined };
}

export { BEZIER_STRIDE };
