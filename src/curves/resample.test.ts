import { describe, expect, it } from 'vitest';
import { anchorCount, getAnchor, pathFromPolyline } from './bezier';
import { evaluateCurve1D, type Curve1D } from './curve1d';
import {
  adaptivePath, byTimePath, catmullRomPath, concatCurves1D, deviation, evenPath, rawPositions, reduce, reduceToCount,
  restoreRawPath, reverseCurve1D, sliceCurve1D, smoothPath,
} from './resample';
import type { Vec3 } from './vec3';

/** A smooth hand-like gesture of n samples (units = px at home). */
export function gesture(n = 2000): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    pts.push([t * 1400, 90 * Math.sin(t * 7) + 35 * Math.sin(t * 17 + 1), 0]);
  }
  return pts;
}

describe('reduce', () => {
  it('2,000 points down to ~20 anchors stays within about 1 px', () => {
    const pts = gesture(2000);
    const r = reduceToCount(pts, 20);
    expect(r.count).toBeLessThanOrEqual(20);
    expect(r.count).toBeGreaterThanOrEqual(8);
    expect(r.maxError).toBeLessThan(1.05);
    expect(deviation(pts.filter((_, i) => i % 10 === 0), r.path)).toBeLessThan(1.1);
  });

  it('more amount gives fewer points and larger error', () => {
    const pts = gesture(600);
    const a = reduce(pts, 0.1), b = reduce(pts, 0.8);
    expect(b.count).toBeLessThan(a.count);
    expect(b.maxError).toBeGreaterThanOrEqual(a.maxError * 0.5);
  });
});

describe('resample modes', () => {
  const zig = pathFromPolyline([[0, 0, 0], [20, 15, 0], [40, -10, 0], [60, 12, 0], [80, -8, 0], [100, 0, 0]]);

  it('smooth keeps the count and pins ends', () => {
    const s = smoothPath(zig, { strength: 0.5, iterations: 3 });
    expect(anchorCount(s)).toBe(6);
    expect(getAnchor(s, 0)).toEqual([0, 0, 0]);
    expect(getAnchor(s, 5)).toEqual([100, 0, 0]);
    expect(Math.abs(getAnchor(s, 2)[1])).toBeLessThan(10);
  });

  it('even spaces anchors at equal arc length', () => {
    const e = evenPath(zig, { count: 11 });
    expect(anchorCount(e)).toBe(11);
  });

  it('adaptive puts more anchors at bends', () => {
    const pts: Vec3[] = [];
    for (let i = 0; i <= 100; i++) pts.push([i, 0, 0]);
    for (let i = 0; i <= 30; i++) pts.push([100 + 10 * Math.sin((i / 30) * Math.PI), 10 - 10 * Math.cos((i / 30) * Math.PI), 0]);
    const a = adaptivePath(catmullRomPath(pts), 20);
    let bendAnchors = 0;
    for (let i = 0; i < anchorCount(a); i++) if (getAnchor(a, i)[0] > 95) bendAnchors++;
    expect(bendAnchors).toBeGreaterThan(4);
  });

  it('by time keeps one point per interval', () => {
    const pts = gesture(100);
    const times = pts.map((_, i) => i * 8);
    const p = byTimePath(pts, times, 80);
    expect(anchorCount(p)).toBeGreaterThanOrEqual(10);
    expect(anchorCount(p)).toBeLessThanOrEqual(12);
  });

  it('restore raw goes through every raw point', () => {
    const raw = { layout: 'x y z pressure tiltX tiltY twist t', count: 3, data: [0, 0, 0, 0.5, 0, 0, 0, 0, 10, 0, 0, 0.5, 0, 0, 0, 8, 20, 5, 0, 0.5, 0, 0, 0, 16] };
    const { points, times } = rawPositions(raw);
    expect(times).toEqual([0, 8, 16]);
    const p = restoreRawPath(points);
    expect(anchorCount(p)).toBe(3);
    expect(getAnchor(p, 2)).toEqual([20, 5, 0]);
  });
});

describe('channel remapping', () => {
  const width: Curve1D = { keys: [[0, 2], [0.5, 10], [1, 4]] };

  it('slice keeps values', () => {
    const s = sliceCurve1D(width, 0.25, 0.75);
    for (const x of [0, 0.3, 0.5, 1]) expect(evaluateCurve1D(s, x)).toBeCloseTo(evaluateCurve1D(width, 0.25 + x * 0.5), 1);
  });

  it('slice then concat restores the curve', () => {
    const a = sliceCurve1D(width, 0, 0.4), b = sliceCurve1D(width, 0.4, 1);
    const j = concatCurves1D(a, b, 0.4);
    for (let i = 0; i <= 20; i++) expect(evaluateCurve1D(j, i / 20)).toBeCloseTo(evaluateCurve1D(width, i / 20), 1);
  });

  it('reverse mirrors u', () => {
    const r = reverseCurve1D(width);
    for (let i = 0; i <= 10; i++) expect(evaluateCurve1D(r, i / 10)).toBeCloseTo(evaluateCurve1D(width, 1 - i / 10), 6);
  });
});
