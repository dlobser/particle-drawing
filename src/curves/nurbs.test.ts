import { describe, expect, it } from 'vitest';
import { pathFromPolyline, sampleBezier, makePath, type BezierPath } from './bezier';
import { buildArcLengthTable, paramAtLength } from './arcLength';
import {
  bezierToNurbs, closestParam, cvCount, fitNurbs, getCv, insertKnot, moveCurvePoint, nurbsDomain, nurbsFromCvs,
  nurbsPoint, nurbsToBezier, periodicNurbs, reverseNurbs, sampleNurbs, setCv, type NurbsCurve,
} from './nurbs';
import { strokeArcTable, withNurbs } from './nurbsStroke';
import type { Vec3 } from './vec3';

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function maxGap(f: (u: number) => Vec3, g: (u: number) => Vec3, n = 200) {
  let worst = 0;
  for (let i = 0; i <= n; i++) worst = Math.max(worst, dist(f(i / n), g(i / n)));
  return worst;
}

const wavy: BezierPath = makePath([
  { a: [0, 0, 0], in: [0, 0, 0], out: [30, 40, 0] },
  { a: [100, 0, 0], in: [70, -40, 0], out: [130, 40, 5] },
  { a: [200, 20, 0], in: [170, 50, 0], out: [200, 20, 0] },
]);

describe('nurbs evaluation', () => {
  it('degree 1 is the control polygon', () => {
    const c = nurbsFromCvs([[0, 0, 0], [10, 0, 0], [10, 10, 0]], 1);
    expect(nurbsPoint(c, 0.5)).toEqual([5, 0, 0]);
    expect(nurbsPoint(c, 1.5)).toEqual([10, 5, 0]);
  });

  it('clamped curves interpolate their end CVs', () => {
    for (const d of [2, 3, 5]) {
      const pts: Vec3[] = [[0, 0, 0], [10, 20, 0], [30, -10, 0], [50, 5, 0], [70, 30, 0], [90, 0, 0]];
      const c = nurbsFromCvs(pts, d);
      expect(dist(sampleNurbs(c, 0).position, pts[0])).toBeLessThan(1e-9);
      expect(dist(sampleNurbs(c, 1).position, pts[5])).toBeLessThan(1e-9);
    }
  });

  it('weights pull the curve toward a CV (rational quarter circle)', () => {
    const c: NurbsCurve = { degree: 2, cvs: [1, 0, 0, 1, 1, 0, 0, 1, 0], weights: [1, Math.SQRT1_2, 1], knots: [0, 0, 0, 1, 1, 1], closed: false };
    for (let i = 0; i <= 10; i++) {
      const p = sampleNurbs(c, i / 10).position;
      expect(Math.hypot(p[0], p[1])).toBeCloseTo(1, 9);
    }
  });

  it('tangent matches finite differences', () => {
    const c = nurbsFromCvs([[0, 0, 0], [10, 20, 0], [30, -10, 0], [50, 5, 0]], 3);
    const s = sampleNurbs(c, 0.4);
    const a = sampleNurbs(c, 0.4 + 1e-5).position, b = sampleNurbs(c, 0.4 - 1e-5).position;
    const fd = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const l = Math.hypot(...fd);
    expect(s.tangent[0]).toBeCloseTo(fd[0] / l, 4);
    expect(s.tangent[1]).toBeCloseTo(fd[1] / l, 4);
  });
});

describe('bezier <-> nurbs', () => {
  it('bezier -> nurbs is exact', () => {
    const n = bezierToNurbs(wavy);
    expect(n.degree).toBe(3);
    expect(cvCount(n)).toBe(7);
    // same per-segment parameterisation, so compare directly
    expect(maxGap((u) => sampleBezier(wavy, u).position, (u) => sampleNurbs(n, u).position)).toBeLessThan(1e-9);
  });

  it('nurbs -> bezier by knot insertion is exact for degree 1, 2, 3', () => {
    const pts: Vec3[] = [[0, 0, 0], [10, 20, 0], [30, -10, 4], [50, 5, 0], [70, 30, 0], [90, 0, 0]];
    for (const d of [1, 2, 3]) {
      const n = nurbsFromCvs(pts, d);
      const { path, exact } = nurbsToBezier(n);
      expect(exact).toBe(true);
      // compare by arc length (parameterisations differ)
      const ta = strokeArcTable({ type: 'nurbs', closed: false, points: [], nurbs: n });
      const tb = buildArcLengthTable(path);
      expect(tb.total).toBeCloseTo(ta.total, 1);
      const ra = ta.resample(50);
      for (let i = 0; i < 50; i++) {
        const s = (tb.total * i) / 49;
        const q = sampleBezier(path, paramAtLength(tb, s)).position;
        expect(dist(q, [ra.positions[i * 3], ra.positions[i * 3 + 1], ra.positions[i * 3 + 2]])).toBeLessThan(0.05);
      }
    }
  });

  it('round trip bezier -> nurbs -> bezier keeps anchors', () => {
    const { path } = nurbsToBezier(bezierToNurbs(wavy));
    expect(path.points.length).toBe(wavy.points.length);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 9; k++) {
      // in-handle of the first and out-handle of the last anchor are free; skip them
      if ((i === 0 && k >= 3 && k < 6) || (i === 2 && k >= 6)) continue;
      expect(path.points[i * 9 + k]).toBeCloseTo(wavy.points[i * 9 + k], 9);
    }
  });

  it('rational / degree 5 curves are refitted within tolerance', () => {
    const pts: Vec3[] = [[0, 0, 0], [20, 40, 0], [50, -20, 0], [80, 30, 0], [110, -10, 0], [140, 20, 0], [170, 0, 0]];
    const n = nurbsFromCvs(pts, 5);
    const { path, exact } = nurbsToBezier(n, { tolerance: 0.2 });
    expect(exact).toBe(false);
    const dense: Vec3[] = [];
    for (let i = 0; i <= 300; i++) dense.push(sampleNurbs(n, i / 300).position);
    const table = buildArcLengthTable(path, 64);
    // every dense sample should be near the Bezier
    for (const q of dense) {
      let best = Infinity;
      for (let k = 0; k <= 400; k++) best = Math.min(best, dist(q, sampleBezier(path, paramAtLength(table, (table.total * k) / 400)).position));
      expect(best).toBeLessThan(0.6);
    }
  });
});

describe('editing', () => {
  it('knot insertion preserves shape', () => {
    const n = nurbsFromCvs([[0, 0, 0], [10, 20, 0], [30, -10, 0], [50, 5, 0], [70, 0, 0]], 3);
    const m = insertKnot(n, 0.7);
    expect(cvCount(m)).toBe(cvCount(n) + 1);
    const [a, b] = nurbsDomain(n);
    expect(maxGap((u) => nurbsPoint(n, a + (b - a) * u), (u) => nurbsPoint(m, a + (b - a) * u))).toBeLessThan(1e-9);
  });

  it('edit-point mode moves the curve point onto the target', () => {
    const n = nurbsFromCvs([[0, 0, 0], [10, 20, 0], [30, -10, 0], [50, 5, 0], [70, 0, 0]], 3);
    const t = 0.9;
    const m = moveCurvePoint(n, t, [35, 25, 0]);
    expect(dist(nurbsPoint(m, t), [35, 25, 0])).toBeLessThan(1e-6);
  });

  it('closest param finds the point', () => {
    const n = nurbsFromCvs([[0, 0, 0], [10, 20, 0], [30, -10, 0], [50, 5, 0]], 3);
    const q = nurbsPoint(n, 0.37);
    expect(closestParam(n, q)).toBeCloseTo(0.37, 4);
  });

  it('periodic curves close smoothly and wrapped CVs follow edits', () => {
    const pts: Vec3[] = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]];
    const c = periodicNurbs(pts, 3);
    expect(dist(sampleNurbs(c, 0).position, sampleNurbs(c, 1).position)).toBeLessThan(1e-9);
    setCv(c, 0, [-5, -5, 0]);
    expect(getCv(c, 4)).toEqual([-5, -5, 0]);
    expect(dist(sampleNurbs(c, 0).position, sampleNurbs(c, 1).position)).toBeLessThan(1e-9);
  });

  it('reverse keeps the shape', () => {
    const n = nurbsFromCvs([[0, 0, 0], [10, 20, 0], [30, -10, 0], [50, 5, 0], [70, 0, 0]], 3);
    const r = reverseNurbs(n);
    expect(maxGap((u) => sampleNurbs(n, u).position, (u) => sampleNurbs(r, 1 - u).position)).toBeLessThan(1e-9);
  });

  it('least-squares fit approximates points with few CVs', () => {
    const pts: Vec3[] = [];
    for (let i = 0; i <= 200; i++) pts.push([i, 20 * Math.sin(i / 30), 0]);
    const n = fitNurbs(pts, 10, 3);
    expect(cvCount(n)).toBe(10);
    for (const q of pts) expect(dist(nurbsPoint(n, closestParam(n, q)), q)).toBeLessThan(0.5);
  });

  it('withNurbs keeps a Bezier mirror for Bezier-only readers', () => {
    const n = bezierToNurbs(pathFromPolyline([[0, 0, 0], [50, 0, 0], [50, 50, 0]]));
    const c = withNurbs({ type: 'bezier', closed: false, count: 0, points: [] }, n);
    expect(c.type).toBe('nurbs');
    expect(c.count).toBe(3);
  });
});
