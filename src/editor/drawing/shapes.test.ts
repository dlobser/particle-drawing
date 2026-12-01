import { describe, expect, it } from 'vitest';
import { createBrush } from '../../core';
import { resampleByArcLength } from '../../curves/arcLength';
import { evaluateCurve1D } from '../../curves/curve1d';
import type { Vec3 } from '../../curves/vec3';
import { pressureAt, shapePath, shapeStroke } from './shapes';

const pts = (path: { points: number[] }, n = 50) => {
  const r = resampleByArcLength({ closed: false, ...path } as never, n);
  const out: Vec3[] = [];
  for (let i = 0; i < r.count; i++) out.push([r.positions[i * 3], r.positions[i * 3 + 1], r.positions[i * 3 + 2]]);
  return { out, length: r.length };
};

describe('shape paths', () => {
  it('line, rectangle and ellipse have the expected geometry', () => {
    const line = shapePath({ kind: 'line', a: [0, 0, 0], b: [300, 400, 0] })!;
    expect(pts(line.path).length).toBeCloseTo(500, 3);
    const rect = shapePath({ kind: 'rectangle', a: [0, 0, 0], b: [100, 50, 0] })!;
    expect(rect.path.closed).toBe(true);
    expect(resampleByArcLength(rect.path, 10).length).toBeCloseTo(300, 3);
    const sq = shapePath({ kind: 'rectangle', a: [0, 0, 0], b: [100, 50, 0], square: true })!;
    expect(resampleByArcLength(sq.path, 10).length).toBeCloseTo(400, 3);
    const circle = shapePath({ kind: 'ellipse', a: [0, 0, 0], b: [100, 0, 0], fromCentre: true, square: true })!;
    const r = resampleByArcLength(circle.path, 200);
    expect(r.length).toBeCloseTo(2 * Math.PI * 100, 0);
    for (let i = 0; i < r.count; i++) expect(Math.hypot(r.positions[i * 3], r.positions[i * 3 + 1])).toBeCloseTo(100, -0.5);
  });

  it('arc passes through the three points on one circle', () => {
    // circle centre (0,0) r 100: from (100,0) through (0,100) to (-100,0)
    const arc = shapePath({ kind: 'arc', a: [100, 0, 0], b: [-100, 0, 0], through: [0, 100, 0] })!;
    const { out, length } = pts(arc.path, 101);
    expect(length).toBeCloseTo(Math.PI * 100, 0);
    for (const p of out) expect(Math.hypot(p[0], p[1])).toBeCloseTo(100, 0);
    expect(out[50][1]).toBeCloseTo(100, 0);
    // the other way round goes through the bottom
    const arc2 = shapePath({ kind: 'arc', a: [100, 0, 0], b: [-100, 0, 0], through: [0, -100, 0] })!;
    expect(pts(arc2.path, 101).out[50][1]).toBeCloseTo(-100, 0);
    // a long arc (more than half the circle)
    const arc3 = shapePath({ kind: 'arc', a: [100, 0, 0], b: [0, 100, 0], through: [0, -100, 0] })!;
    expect(pts(arc3.path, 101).length).toBeCloseTo(1.5 * Math.PI * 100, 0);
  });
});

describe('shape strokes', () => {
  it('apply the pressure preset through the brush dynamics', () => {
    expect(pressureAt('taper', 0)).toBeLessThan(0.2);
    expect(pressureAt('taper', 0.5)).toBeCloseTo(1);
    const sp = shapePath({ kind: 'line', a: [0, 0, 0], b: [1000, 0, 0] })!;
    const brush = createBrush();
    const s = shapeStroke(sp, { id: 'k1', surface: 's', look: 'l', color: [0, 0, 0, 1], seed: 3, brush, preset: 'taper' });
    expect(s.curve.count).toBe(2);
    const w = s.channels.width;
    expect(evaluateCurve1D(w, 0.5)).toBeGreaterThan(evaluateCurve1D(w, 0.01) * 2);
    const even = shapeStroke(sp, { id: 'k2', surface: 's', look: 'l', color: [0, 0, 0, 1], seed: 3, brush, preset: 'even' });
    expect(evaluateCurve1D(even.channels.width, 0.1)).toBeCloseTo(evaluateCurve1D(even.channels.width, 0.6), 1);
  });
});
