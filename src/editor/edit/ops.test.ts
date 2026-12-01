import { describe, expect, it } from 'vitest';
import { RAW_LAYOUT, type Stroke } from '../../core';
import { bakeStroke } from '../../engine/bake/bakeStroke';
import { SAMPLE_FLOATS, S_WIDTH } from '../../engine/bake/layout';
import { anchorCount, getAnchor, pathFromPolyline } from '../../curves/bezier';
import { evaluateCurve1D } from '../../curves/curve1d';
import { fitBezierPath } from '../../curves/fit';
import { reduceTolerance } from '../../curves/resample';
import type { Vec3 } from '../../curves/vec3';
import {
  convertStroke, cutStroke, defaultResampleParams, defaultSoftSelection, deletePoints, editPoints, insertPointAt, joinStrokes,
  moveHandle, pointArcPositions, resampleStroke, reverseStroke, setClosed, setPointType, softWeights, transformPoints,
} from './ops';

function gesture(n: number): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    pts.push([t * 1400, 90 * Math.sin(t * 7) + 35 * Math.sin(t * 17 + 1), 0]);
  }
  return pts;
}

function makeStroke(pts: Vec3[], fitTol = 0.05): Stroke {
  const fit = fitBezierPath(pts, { tolerance: fitTol });
  const raw: number[] = [];
  pts.forEach((p, i) => raw.push(p[0], p[1], p[2], 0.5, 0, 0, 0, i * 4));
  return {
    id: 'k1', kind: 'ink', surface: 's1', look: 'lk', color: [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed: false, count: fit.path.points.length / 9, points: fit.path.points },
    raw: { layout: RAW_LAYOUT, count: pts.length, data: raw },
    channels: { width: { keys: [[0, 2], [0.3, 14], [0.7, 6], [1, 1]] }, opacity: { keys: [[0, 1], [1, 0.4]] } },
  };
}

const widthsOf = (s: Stroke) => {
  const b = bakeStroke(s);
  const out: number[] = [];
  for (let i = 0; i < b.count; i += Math.max(1, Math.floor(b.count / 50))) out.push(b.data[i * SAMPLE_FLOATS + S_WIDTH]);
  return { out, count: b.count };
};

describe('resample on strokes', () => {
  it('2,000-point stroke reduced to ~20 points stays within ~1 px, width channel intact', () => {
    const pts = gesture(2000);
    const s = makeStroke(pts);
    // find the amount that gives about 20 points
    let lo = 0, hi = 1, best = resampleStroke(s, { ...defaultResampleParams(), mode: 'reduce', amount: 1 });
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      const r = resampleStroke(s, { ...defaultResampleParams(), mode: 'reduce', amount: mid });
      if (r.count <= 20) {
        best = r;
        hi = mid;
      } else lo = mid;
    }
    expect(best.count).toBeLessThanOrEqual(20);
    expect(best.count).toBeGreaterThanOrEqual(10);
    expect(best.maxError).toBeLessThan(1.1);
    expect(reduceTolerance(pts, hi)).toBeGreaterThan(0);
    // channels are untouched and the baked width along u matches
    expect(best.stroke.channels).toEqual(s.channels);
    expect(best.stroke.raw).toEqual(s.raw);
    const a = widthsOf(s), b = widthsOf(best.stroke);
    expect(b.count).toBe(a.count);
    a.out.forEach((w, i) => expect(b.out[i]).toBeCloseTo(w, 3));
  });

  it('restore brings back an anchor per raw sample', () => {
    const s = makeStroke(gesture(50));
    const r = resampleStroke(s, { ...defaultResampleParams(), mode: 'restore' });
    expect(r.count).toBe(50);
  });

  it('works on NURBS strokes and keeps the type', () => {
    const s = convertStroke(makeStroke(gesture(200), 0.5), 'nurbs');
    const r = resampleStroke(s, { ...defaultResampleParams(), mode: 'even', count: 12 });
    expect(r.stroke.curve.type).toBe('nurbs');
    expect(r.count).toBe(12);
  });
});

describe('point operations', () => {
  const base = (): Stroke => ({
    id: 'k2', kind: 'ink', surface: 's1', look: 'lk', color: [0, 0, 0, 1], seed: 2,
    curve: { type: 'bezier', closed: false, count: 4, points: pathFromPolyline([[0, 0, 0], [30, 20, 0], [60, -10, 0], [90, 0, 0]]).points },
    channels: { width: { keys: [[0, 2], [1, 10]] } },
  });

  it('insert keeps the shape and adds one anchor', () => {
    const s = base();
    const t = insertPointAt(s, 0.5);
    expect(anchorCount({ closed: false, points: t.curve.points })).toBe(5);
    const a = widthsOf(s), b = widthsOf(t);
    expect(b.count).toBe(a.count);
  });

  it('delete refits and keeps the ends', () => {
    const s = insertPointAt(base(), 0.4);
    const d = deletePoints(s, new Set([1]))!;
    expect(d.curve.count).toBe(4);
    expect(getAnchor({ closed: false, points: d.curve.points }, 0)).toEqual([0, 0, 0]);
  });

  it('cut splits channels and join puts them back', () => {
    const s = base();
    const parts = cutStroke(s, 0.5)!;
    expect(parts).toHaveLength(2);
    const [a, b] = parts;
    expect(evaluateCurve1D(a.channels.width, 1)).toBeCloseTo(6, 0);
    expect(evaluateCurve1D(b.channels.width, 0)).toBeCloseTo(6, 0);
    const j = joinStrokes(a, b);
    for (const u of [0, 0.25, 0.75, 1]) expect(evaluateCurve1D(j.channels.width, u)).toBeCloseTo(evaluateCurve1D(s.channels.width, u), 0);
  });

  it('reverse flips point order and channels', () => {
    const r = reverseStroke(base());
    expect(editPoints(r)[0]).toEqual([90, 0, 0]);
    expect(evaluateCurve1D(r.channels.width, 0)).toBeCloseTo(10, 6);
  });

  it('close and open', () => {
    const c = setClosed(base(), true);
    expect(c.curve.closed).toBe(true);
    const o = setClosed(c, false);
    expect(o.curve.closed).toBe(false);
    expect(o.curve.count).toBe(5);
  });

  it('smooth handles stay aligned, corner handles move freely', () => {
    let s = setPointType(base(), [1], 'smooth');
    s = moveHandle(s, 1, 'out', [40, 30, 0]);
    const p = s.curve.points;
    const a: Vec3 = [p[9], p[10], p[11]];
    const hin: Vec3 = [p[12], p[13], p[14]], hout: Vec3 = [p[15], p[16], p[17]];
    const cross = (hin[0] - a[0]) * (hout[1] - a[1]) - (hin[1] - a[1]) * (hout[0] - a[0]);
    expect(Math.abs(cross)).toBeLessThan(1e-6);
    const c = moveHandle(setPointType(base(), [1], 'corner'), 1, 'out', [40, 30, 0]);
    expect(c.curve.points.slice(12, 15)).toEqual(base().curve.points.slice(12, 15));
  });

  it('soft selection falls off along the stroke', () => {
    const s = base();
    const soft = { ...defaultSoftSelection(), enabled: true, radius: 60 };
    const w = softWeights(s, new Set([1]), soft);
    expect(w.get(1)).toBe(1);
    expect(w.get(0)! > 0 && w.get(0)! < 1).toBe(true);
    const moved = transformPoints(s, w, (p) => [p[0], p[1] + 10, p[2]]);
    expect(editPoints(moved)[1][1]).toBeCloseTo(30, 6);
    expect(editPoints(moved)[0][1]).toBeGreaterThan(0);
    expect(pointArcPositions(s)[3]).toBe(1);
  });

  it('bezier <-> nurbs switch keeps the shape', () => {
    const s = base();
    const n = convertStroke(s, 'nurbs');
    expect(n.curve.type).toBe('nurbs');
    const back = convertStroke(n, 'bezier');
    for (let i = 0; i < back.curve.points.length; i++) {
      if (i >= 3 && i < 6) continue;
      if (i >= 33) continue;
      expect(back.curve.points[i]).toBeCloseTo(s.curve.points[i], 6);
    }
  });
});
