import { describe, expect, it } from 'vitest';
import { pathFromPolyline, sampleBezier } from '../../curves/bezier';
import type { Vec3 } from '../../curves/vec3';
import type { Stroke, Track } from '../types';
import {
  alignAnchors, applyShapeKeys, evaluateShapeKeys, setShapeKeyType, shapeKeyRange, shapeKeysOf, shapeKeysTimeDependent, shapeKeyType,
  unifyBezier, type ShapeKeyframe,
} from './shapeKeys';

const curveOf = (pts: Vec3[], closed = false) => {
  const p = pathFromPolyline(pts, closed);
  return { type: 'bezier' as const, closed: p.closed, count: p.points.length / 9, points: p.points };
};
const line = (y: number, n = 2, x0 = 0, x1 = 100): Vec3[] => Array.from({ length: n }, (_, i) => [x0 + ((x1 - x0) * i) / (n - 1), y, 0] as Vec3);
let kid = 0;
const key = (t: number, pts: Vec3[], extra: Partial<ShapeKeyframe> = {}): ShapeKeyframe => ({ id: `k${++kid}`, t, v: 0, shape: { curve: curveOf(pts) }, ...extra });
const track = (keys: ShapeKeyframe[]): Track => ({ id: 'tr', target: 's', path: 'shape', keys });
const stroke = (): Stroke => ({ id: 's', kind: 'ink', surface: 'home', look: 'L', color: [0, 0, 0, 1], seed: 1, curve: curveOf(line(-50)), channels: { width: { keys: [[0, 8], [1, 8]] } } });
const ys = (pts: number[]) => pts.filter((_, i) => i % 9 === 1);
const evalAt = (tr: Track, t: number) => evaluateShapeKeys(tr, shapeKeysOf(tr), t, stroke())!;

describe('shape keys: evaluation', () => {
  it('passes through every key and holds outside the range', () => {
    const tr = track([key(0, line(0)), key(12, line(100))]);
    expect(ys(evalAt(tr, 0).curve.points)).toEqual([0, 0]);
    expect(ys(evalAt(tr, 12).curve.points)).toEqual([100, 100]);
    expect(ys(evalAt(tr, -5).curve.points)).toEqual([0, 0]);
    expect(ys(evalAt(tr, 40).curve.points)).toEqual([100, 100]);
    // two smooth ends with no neighbours: zero tangents, symmetric ease: halfway at the middle
    for (const y of ys(evalAt(tr, 6).curve.points)) expect(y).toBeCloseTo(50, 9);
  });

  it('linear keys move at constant speed; hold steps', () => {
    const a = key(0, line(0)), b = key(10, line(100));
    setShapeKeyType(a, 'linear');
    setShapeKeyType(b, 'linear');
    const tr = track([a, b]);
    for (const y of ys(evalAt(tr, 2.5).curve.points)) expect(y).toBeCloseTo(25, 9);
    setShapeKeyType(a, 'hold');
    expect(shapeKeyType(a)).toBe('hold');
    expect(a.out).toBe('stepped');
    for (const y of ys(evalAt(tr, 9.5).curve.points)) expect(y).toBeCloseTo(0, 9);
  });

  it('smooth multi-key: the middle key gets a tangent from its neighbours (no stop between monotone keys)', () => {
    const tr = track([key(0, line(0)), key(10, line(50)), key(20, line(100))]);
    const before = ys(evalAt(tr, 9.9).curve.points)[0];
    const after = ys(evalAt(tr, 10.1).curve.points)[0];
    expect(after - before).toBeGreaterThan(0.5); // ~5 units per frame through the key
    expect(ys(evalAt(tr, 10).curve.points)[0]).toBe(50);
  });

  it('a timing curve remaps the progress of its segment', () => {
    const a = key(0, line(0), { timing: { keys: [[0, 0, 0, 0], [0.5, 1, 0, 0], [1, 1, 0, 0]] } });
    setShapeKeyType(a, 'linear');
    const b = key(10, line(100));
    setShapeKeyType(b, 'linear');
    const tr = track([a, b]);
    expect(ys(evalAt(tr, 5).curve.points)[0]).toBeCloseTo(100, 6);
  });

  it('keys keep their own shape when moved in time (retiming)', () => {
    const a = key(0, line(0)), b = key(12, line(100));
    const tr = track([a, b]);
    const at6 = ys(evalAt(tr, 6).curve.points)[0];
    b.t = 20; // move the second key in time
    expect(ys(evalAt(tr, 10).curve.points)[0]).toBeCloseTo(at6, 9);
    expect(ys(evalAt(tr, 20).curve.points)).toEqual([100, 100]);
    expect(ys(evalAt(tr, 12).curve.points)[0]).toBeLessThan(100);
  });

  it('different point counts: anchors are matched by arc length and the halfway shape is the average', () => {
    const tr = track([key(0, line(0, 3)), key(10, line(100, 5))]);
    const mid = evalAt(tr, 5).curve;
    expect(mid.count).toBe(5);
    for (let i = 0; i <= 20; i++) {
      const p = sampleBezier({ closed: false, points: mid.points }, i / 20).position;
      expect(p[1]).toBeCloseTo(50, 6);
    }
    // exactly on a key: that key's own topology
    expect(evalAt(tr, 0).curve.count).toBe(3);
    expect(evalAt(tr, 10).curve.count).toBe(5);
  });

  it('inserting a point on one key leaves the others matched point for point', () => {
    const u = unifyBezier([curveOf(line(0, 4)), curveOf(line(0, 5)), curveOf(line(30, 4))]);
    expect(u.paths.every((p) => p.length === u.paths[0].length)).toBe(true);
    // the split keeps the shape of the 4-point keys exactly (still a straight line at y = 30)
    const third = u.paths[2];
    for (let i = 0; i < third.length / 9; i++) expect(third[i * 9 + 1]).toBeCloseTo(30, 9);
    expect(alignAnchors([0, 0.33, 0.66, 1], [0, 0.25, 0.5, 0.75, 1]).length).toBe(4);
  });

  it('partial keys pin only their points; the others follow the whole keys', () => {
    const k1 = key(0, line(0, 3)), k2 = key(20, line(0, 3));
    const pinned = line(0, 3);
    pinned[1] = [50, 80, 0];
    const kp = key(10, pinned);
    kp.shape.pins = [1];
    // a non-pinned point of the partial key that differs: must be ignored
    kp.shape.curve.points[1] = 999;
    const tr = track([k1, kp, k2]);
    const at10 = ys(evalAt(tr, 10).curve.points);
    expect(at10[1]).toBeCloseTo(80, 9);
    expect(at10[0]).toBeCloseTo(0, 9);
    expect(at10[2]).toBeCloseTo(0, 9);
    expect(ys(evalAt(tr, 5).curve.points)[1]).toBeGreaterThan(10);
  });

  it('channels and colour interpolate; keys without channels use the stroke\'s', () => {
    const a = key(0, line(0)), b = key(10, line(0));
    a.shape.channels = { width: { keys: [[0, 2], [1, 2]] } };
    b.shape.channels = { width: { keys: [[0, 10], [1, 10]] } };
    a.shape.color = [1, 0, 0, 1];
    b.shape.color = [1, 0, 0, 1];
    const r = evalAt(track([a, b]), 5);
    expect(r.channels.width.keys[3][1]).toBeCloseTo(6, 6);
    expect(r.color[0]).toBeCloseTo(1, 4);
    const plain = evalAt(track([key(0, line(0)), key(10, line(10))]), 5);
    expect(plain.channels.width.keys[0][1]).toBe(8);
  });

  it('closed curves with different counts stay closed', () => {
    const sq = (s: number, n: number): Vec3[] => {
      const c: Vec3[] = [[0, 0, 0], [s, 0, 0], [s, s, 0], [0, s, 0]];
      return c.slice(0, n);
    };
    const a = key(0, sq(100, 4)), b = key(10, sq(100, 3));
    a.shape.curve = curveOf(sq(100, 4), true);
    b.shape.curve = curveOf(sq(100, 3), true);
    const mid = evalAt(track([a, b]), 5).curve;
    expect(mid.closed).toBe(true);
    expect(mid.count).toBe(4);
  });

  it('time dependence only strictly between the first and last key', () => {
    const tr = track([key(4, line(0)), key(12, line(100))]);
    expect(shapeKeyRange(tr)).toEqual([4, 12]);
    expect(shapeKeysTimeDependent(tr, 3)).toBe(false);
    expect(shapeKeysTimeDependent(tr, 4)).toBe(false);
    expect(shapeKeysTimeDependent(tr, 8)).toBe(true);
    expect(shapeKeysTimeDependent(tr, 12)).toBe(false);
    expect(shapeKeysTimeDependent(tr, 30)).toBe(false);
    expect(shapeKeysTimeDependent(track([key(4, line(0))]), 8)).toBe(false);
  });

  it('applyShapeKeys: bake key follows the evaluated shape; pending wins', () => {
    const tr = track([key(0, line(0)), key(10, line(100))]);
    const s = stroke();
    const a = applyShapeKeys(s, tr, 2), b = applyShapeKeys(s, tr, 3), c = applyShapeKeys(s, tr, 30), d = applyShapeKeys(s, tr, 40);
    expect(a.__bakeKey).not.toBe(b.__bakeKey);
    expect(c.__bakeKey).toBe(d.__bakeKey);
    const p = applyShapeKeys(s, tr, 5, { curve: curveOf(line(7)) });
    expect(ys(p.curve.points)).toEqual([7, 7]);
    expect(s.curve.points[1]).toBe(-50); // the document stroke is untouched
  });
});
