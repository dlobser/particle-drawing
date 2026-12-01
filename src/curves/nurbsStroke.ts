/**
 * One interface for both stroke curve types (spec "curves": curve.sample(u) -> { position, tangent }).
 * The engine bake, picking helpers and forces call these and do not care which type a stroke uses.
 *
 * Stroke curve data: `{ type: 'bezier' | 'nurbs', closed, count, points, nurbs? }`.
 * For type 'nurbs' the NURBS in `nurbs` is the truth, and `points` holds its Bezier equivalent
 * (exact for non-rational degree <= 3, refitted otherwise) so code that only reads Bezier anchors
 * keeps working. Keep the two in sync with `withNurbs()`.
 */
import { buildArcLengthTable, resampleByArcLength, type ResampledCurve } from './arcLength';
import { type BezierPath, type CurveSample, BEZIER_STRIDE, sampleBezier, segmentCount } from './bezier';
import { type NurbsCurve, editableCvCount, nurbsDomain, nurbsToBezier, sampleNurbs } from './nurbs';
import { normalize } from './vec3';

export interface StrokeCurveLike {
  type: string;
  closed: boolean;
  count?: number;
  points: number[];
  nurbs?: NurbsCurve;
}

export interface CurveSampler {
  sample(u: number): CurveSample;
  /** Rough number of pieces, used to size arc-length tables. */
  spans: number;
}

export function isNurbsCurve(c: StrokeCurveLike): c is StrokeCurveLike & { nurbs: NurbsCurve } {
  return c.type === 'nurbs' && !!c.nurbs && c.nurbs.cvs.length >= 3;
}

export function curveSampler(c: StrokeCurveLike): CurveSampler {
  if (isNurbsCurve(c)) {
    const n = c.nurbs;
    return { sample: (u) => sampleNurbs(n, u), spans: Math.max(1, editableCvCount(n)) * Math.max(1, Math.ceil(n.degree / 2)) };
  }
  const path: BezierPath = { closed: c.closed, points: c.points };
  return { sample: (u) => sampleBezier(path, u), spans: Math.max(1, segmentCount(path)) };
}

export interface ArcTable {
  total: number;
  resample(count: number): ResampledCurve;
}

/** Arc-length table for any stroke curve; `resample(n)` gives n points evenly spaced by length. */
export function strokeArcTable(c: StrokeCurveLike): ArcTable {
  if (!isNurbsCurve(c)) {
    const path: BezierPath = { closed: c.closed, points: c.points };
    const table = buildArcLengthTable(path);
    return { total: table.total, resample: (n) => resampleByArcLength(path, n, table) };
  }
  const s = curveSampler(c);
  // Table entries on knot-span boundaries so corners (degree 1, multiple knots) are hit exactly.
  const n = c.nurbs;
  const [a, b] = nurbsDomain(n);
  const us: number[] = [0];
  const ks = [...new Set(n.knots.filter((k) => k > a && k < b))].sort((x, y) => x - y);
  const bounds = [a, ...ks, b];
  const per = Math.max(8, Math.ceil(32 / Math.max(1, Math.ceil(bounds.length / 16))));
  for (let i = 0; i < bounds.length - 1; i++) {
    for (let k = 1; k <= per; k++) us.push((bounds[i] + ((bounds[i + 1] - bounds[i]) * k) / per - a) / (b - a || 1));
  }
  const steps = us.length - 1;
  const params = Float64Array.from(us);
  const lengths = new Float64Array(steps + 1);
  let prev = s.sample(0).position;
  for (let i = 1; i <= steps; i++) {
    const p = s.sample(params[i]).position;
    lengths[i] = lengths[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    prev = p;
  }
  const total = lengths[steps];
  return {
    total,
    resample(count) {
      const n = Math.max(2, Math.floor(count));
      const positions = new Float32Array(n * 3);
      const tangents = new Float32Array(n * 3);
      let j = 0;
      for (let i = 0; i < n; i++) {
        const target = (total * i) / (n - 1);
        while (j < steps - 1 && lengths[j + 1] < target) j++;
        const span = lengths[j + 1] - lengths[j];
        const f = span > 0 ? Math.min(1, Math.max(0, (target - lengths[j]) / span)) : 0;
        const u = total > 0 ? params[j] + (params[j + 1] - params[j]) * f : i / (n - 1);
        const smp = s.sample(u);
        positions.set(smp.position, i * 3);
        tangents.set(normalize(smp.tangent), i * 3);
      }
      return { count: n, length: total, positions, tangents };
    },
  };
}

/** Return curve data of type 'nurbs' holding `n`, with the Bezier mirror in `points` refreshed. */
export function withNurbs<T extends StrokeCurveLike>(c: T, n: NurbsCurve): T {
  const { path } = nurbsToBezier(n);
  return { ...c, type: 'nurbs', closed: n.closed, nurbs: n, points: path.points, count: path.points.length / BEZIER_STRIDE };
}

/** Return curve data of type 'bezier' with the given path (any NURBS data dropped). */
export function withBezier<T extends StrokeCurveLike>(c: T, path: BezierPath): T {
  const out = { ...c, type: 'bezier', closed: path.closed, points: path.points, count: path.points.length / BEZIER_STRIDE };
  delete (out as StrokeCurveLike).nurbs;
  return out;
}
