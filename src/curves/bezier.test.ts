import { describe, expect, it } from 'vitest';
import { cubicPoint, pathFromPolyline, sampleBezier, segmentCount, makePath } from './bezier';
import { buildArcLengthTable, paramAtLength, resampleByArcLength } from './arcLength';
import type { Vec3 } from './vec3';

const quarterCircle = () => {
  const k = 0.5522847498 * 100;
  return makePath([
    { a: [100, 0, 0], in: [100, 0, 0], out: [100, k, 0] },
    { a: [0, 100, 0], in: [k, 100, 0], out: [0, 100, 0] },
  ]);
};

describe('bezier', () => {
  it('evaluates endpoints and midpoint of a cubic', () => {
    const c: Vec3[] = [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]];
    expect(cubicPoint(c, 0)).toEqual([0, 0, 0]);
    expect(cubicPoint(c, 1)).toEqual([1, 0, 0]);
    const m = cubicPoint(c, 0.5);
    expect(m[0]).toBeCloseTo(0.5);
    expect(m[1]).toBeCloseTo(0.75);
  });

  it('samples a path with unit tangents', () => {
    const p = pathFromPolyline([[0, 0, 0], [10, 0, 0], [10, 10, 0]]);
    expect(segmentCount(p)).toBe(2);
    const s = sampleBezier(p, 0.25);
    expect(s.position[0]).toBeCloseTo(5);
    expect(Math.hypot(...s.tangent)).toBeCloseTo(1);
    expect(s.tangent[0]).toBeCloseTo(1);
  });

  it('counts closed segments', () => {
    const p = pathFromPolyline([[0, 0, 0], [1, 0, 0], [1, 1, 0]], true);
    expect(segmentCount(p)).toBe(3);
  });
});

describe('arc length', () => {
  it('measures a quarter circle', () => {
    const t = buildArcLengthTable(quarterCircle(), 128);
    expect(t.total).toBeCloseTo((Math.PI * 100) / 2, 0);
  });

  it('inverts length to parameter monotonically', () => {
    const t = buildArcLengthTable(quarterCircle());
    let prev = -1;
    for (let s = 0; s <= t.total; s += t.total / 20) {
      const u = paramAtLength(t, s);
      expect(u).toBeGreaterThanOrEqual(prev);
      prev = u;
    }
    expect(paramAtLength(t, -5)).toBe(0);
    expect(paramAtLength(t, t.total + 5)).toBe(1);
  });

  it('resamples at even arc-length spacing', () => {
    // a curve with very uneven parameter speed
    const p = makePath([
      { a: [0, 0, 0], in: [0, 0, 0], out: [0, 0, 0] },
      { a: [100, 0, 0], in: [99, 0, 0], out: [100, 0, 0] },
    ]);
    const r = resampleByArcLength(p, 11);
    for (let i = 0; i < 11; i++) expect(r.positions[i * 3]).toBeCloseTo(i * 10, 0);
    expect(r.length).toBeCloseTo(100, 1);
  });
});
