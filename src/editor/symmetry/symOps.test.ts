import { mat4 } from 'gl-matrix';
import { describe, expect, it } from 'vitest';
import type { Stroke } from '../../core';
import { anchorCount, getAnchor, pathFromPolyline } from '../../curves/bezier';
import { symmetryCopies } from '../../engine/modifiers/symmetry.mod';
import { cutToSide, defaultSymmetrizeOptions, localPlane, realCopies, symmetrizeStroke } from './symOps';

const stroke = (pts: [number, number, number][]): Stroke => ({
  id: 'k1', kind: 'ink', surface: 's', look: 'l', color: [0, 0, 0, 1], seed: 1,
  curve: { type: 'bezier', closed: false, count: pts.length, points: pathFromPolyline(pts).points },
  channels: { width: { keys: [[0, 2], [1, 8]] } },
});
const I = mat4.create();

describe('symmetrize', () => {
  it('cuts a crossing stroke to the positive side', () => {
    const s = stroke([[-50, 0, 0], [0, 10, 0], [50, 0, 0]]);
    const pl = localPlane([1, 0, 0], I, I);
    const out = cutToSide(s, pl, true);
    expect(out).toHaveLength(1);
    const p = { closed: false, points: out[0].curve.points };
    expect(getAnchor(p, 0)[0]).toBeCloseTo(0, 0);
    expect(getAnchor(p, anchorCount(p) - 1)[0]).toBeCloseTo(50, 3);
  });

  it('welds a stroke that ends on the axis with its reflection', () => {
    const s = stroke([[60, 0, 0], [30, 20, 0], [2, 30, 0]]);
    const r = symmetrizeStroke(s, { type: 'mirror', across: 'x' }, I, I, defaultSymmetrizeOptions());
    expect(r.welded.has('k1')).toBe(true);
    const p = { closed: false, points: r.strokes[0].curve.points };
    expect(anchorCount(p)).toBe(5);
    expect(getAnchor(p, 4)[0]).toBeCloseTo(-60, 6);
    expect(getAnchor(p, 2)[0]).toBeCloseTo(0, 6);
  });

  it('keeps everything when side is all and the stroke is off the axis', () => {
    const s = stroke([[60, 0, 0], [30, 20, 0], [20, 30, 0]]);
    const r = symmetrizeStroke(s, { type: 'mirror', across: 'x' }, I, I, defaultSymmetrizeOptions());
    expect(r.welded.size).toBe(0);
    expect(r.strokes[0]).toBe(s);
  });

  it('make real produces one stroke per copy', () => {
    const s = stroke([[60, 0, 0], [30, 20, 0]]);
    const c = symmetryCopies([{ type: 'radial', count: 4 }], I, I, () => undefined);
    const real = realCopies(s, c, true);
    expect(real).toHaveLength(3);
    expect(getAnchor({ closed: false, points: real[0].curve.points }, 0)[1]).toBeCloseTo(60, 6);
  });
});

describe('radial wedge', () => {
  it('wedge planes keep only the wedge around +Y', async () => {
    const { wedgePlanes } = await import('./symOps');
    const planes = wedgePlanes({ type: 'radial', count: 4 });
    expect(planes.length).toBe(2);
    const inside = (p: number[]) => planes.every((w) => {
      const d = w.n[0] * p[0] + w.n[1] * p[1] + w.n[2] * p[2];
      return w.keepPositive ? d >= 0 : d <= 0;
    });
    expect(inside([0, 10, 0])).toBe(true);
    expect(inside([3, 10, 0])).toBe(true);
    expect(inside([10, 1, 0])).toBe(false);
    expect(inside([0, -10, 0])).toBe(false);
  });
});
