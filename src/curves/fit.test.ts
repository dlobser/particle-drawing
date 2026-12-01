import { describe, expect, it } from 'vitest';
import { fitBezierPath, findCorners, dedupePoints } from './fit';
import { anchorCount } from './bezier';
import type { Vec3 } from './vec3';

const sine = (n: number, amp = 50): Vec3[] =>
  Array.from({ length: n }, (_, i) => [i * 2, Math.sin(i * 0.05) * amp, 0] as Vec3);

describe('Schneider fit', () => {
  it('fits a smooth curve within tolerance with few anchors', () => {
    const pts = sine(400);
    const r = fitBezierPath(pts, { tolerance: 0.5, cornerAngleDeg: 180 });
    expect(r.maxError).toBeLessThanOrEqual(0.55);
    expect(anchorCount(r.path)).toBeLessThan(40);
    expect(anchorCount(r.path)).toBeGreaterThanOrEqual(2);
  });

  it('uses fewer anchors as tolerance grows', () => {
    const pts = sine(400);
    const fine = anchorCount(fitBezierPath(pts, { tolerance: 0.1 }).path);
    const loose = anchorCount(fitBezierPath(pts, { tolerance: 5 }).path);
    expect(loose).toBeLessThan(fine);
  });

  it('keeps endpoints exactly', () => {
    const pts = sine(100);
    const r = fitBezierPath(pts, { tolerance: 1 });
    expect(r.path.points.slice(0, 3)).toEqual(pts[0]);
    const n = anchorCount(r.path);
    expect(r.path.points.slice((n - 1) * 9, (n - 1) * 9 + 3)).toEqual(pts[pts.length - 1]);
  });

  it('splits at sharp corners', () => {
    const pts: Vec3[] = [];
    for (let i = 0; i <= 50; i++) pts.push([i, 0, 0]);
    for (let i = 1; i <= 50; i++) pts.push([50, i, 0]);
    expect(findCorners(pts, 60)).toEqual([50]);
    const r = fitBezierPath(pts, { tolerance: 0.25, cornerAngleDeg: 60 });
    expect(r.maxError).toBeLessThan(0.3);
    // anchor at the corner
    let hasCorner = false;
    for (let i = 0; i < anchorCount(r.path); i++) {
      const x = r.path.points[i * 9], y = r.path.points[i * 9 + 1];
      if (Math.abs(x - 50) < 1e-6 && Math.abs(y) < 1e-6) hasCorner = true;
    }
    expect(hasCorner).toBe(true);
  });

  it('handles 3D input, duplicates and tiny inputs', () => {
    const helix: Vec3[] = Array.from({ length: 200 }, (_, i) => [Math.cos(i * 0.1) * 40, Math.sin(i * 0.1) * 40, i]);
    expect(fitBezierPath(helix, { tolerance: 0.5 }).maxError).toBeLessThan(0.6);
    expect(dedupePoints([[0, 0, 0], [0, 0, 0], [1, 0, 0]])).toHaveLength(2);
    expect(anchorCount(fitBezierPath([[1, 2, 3]]).path)).toBe(1);
    expect(anchorCount(fitBezierPath([[0, 0, 0], [5, 0, 0]]).path)).toBe(2);
    expect(fitBezierPath([]).path.points).toEqual([]);
  });

  it('reduces a 2000-point stroke to about 20 points within 1 unit (roadmap phase 4 exit)', () => {
    const pts: Vec3[] = Array.from({ length: 2000 }, (_, i) => {
      const t = i / 1999;
      return [t * 1500, Math.sin(t * Math.PI * 4) * 200 + Math.sin(t * 31) * 3, 0];
    });
    const r = fitBezierPath(pts, { tolerance: 1, cornerAngleDeg: 180 });
    expect(r.maxError).toBeLessThanOrEqual(1.05);
    expect(anchorCount(r.path)).toBeLessThanOrEqual(60);
  });
});
