import { describe, expect, it } from 'vitest';
import { RAW_LAYOUT, type Stroke } from '../../core';
import { pathFromPolyline } from '../../curves/bezier';
import { evaluateCurve1D } from '../../curves/curve1d';
import type { Vec3 } from '../../curves/vec3';
import { accumulateMask, coveredIntervals, cutErase, keptIntervals, MASK_SIZE, mergeIntervals, outlineTouches, softEraseOpacity, strokePiece } from './erase';

/** Straight horizontal stroke 0..1000 units with linear width 1..5 and opacity 1..0.5. */
function lineStroke(closed = false): Stroke {
  const pts: Vec3[] = [];
  for (let i = 0; i <= 10; i++) pts.push([i * 100, 0, 0]);
  const path = pathFromPolyline(pts, false);
  const raw: number[] = [];
  pts.forEach((p, i) => raw.push(p[0], p[1], 0, 0.5, 0, 0, 0, i * 10));
  return {
    id: 'k1', kind: 'ink', surface: 's1', look: 'lk', color: [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed, count: path.points.length / 9, points: path.points },
    raw: { layout: RAW_LAYOUT, count: pts.length, data: raw },
    channels: { width: { keys: [[0, 1], [1, 5]] }, opacity: { keys: [[0, 1], [1, 0.5]] }, hue: { keys: [[0, 0], [0.5, 90], [1, 0]] } },
  };
}

/** Outline like engine.strokeOutline: 101 samples along x = 0..1000 px, half width 2. */
function lineOutline(): Float32Array {
  const o = new Float32Array(101 * 3);
  for (let i = 0; i <= 100; i++) o.set([i * 10, 0, 2], i * 3);
  return o;
}

const width = (s: Stroke, u: number) => evaluateCurve1D(s.channels.width, u);

describe('eraser intervals', () => {
  it('finds the covered arc-length interval of a circle', () => {
    const iv = coveredIntervals(lineOutline(), { ax: 500, ay: 0, bx: 500, by: 0, r: 100 });
    expect(iv).toHaveLength(1);
    expect(iv[0][0]).toBeCloseTo(0.4, 2);
    expect(iv[0][1]).toBeCloseTo(0.6, 2);
  });

  it('a capsule covers the swept path; misses report nothing', () => {
    const iv = coveredIntervals(lineOutline(), { ax: 100, ay: 0, bx: 300, by: 0, r: 10 });
    expect(iv[0][0]).toBeCloseTo(0.09, 2);
    expect(iv[0][1]).toBeCloseTo(0.31, 2);
    expect(coveredIntervals(lineOutline(), { ax: 500, ay: 50, bx: 500, by: 50, r: 10 })).toEqual([]);
    expect(outlineTouches(lineOutline(), { ax: 500, ay: 11, bx: 500, by: 11, r: 10 })).toBe(true); // width counts
    expect(outlineTouches(lineOutline(), { ax: 500, ay: 13, bx: 500, by: 13, r: 10 })).toBe(false);
  });

  it('merges and inverts intervals', () => {
    expect(mergeIntervals([[0.5, 0.6], [0.1, 0.2], [0.15, 0.3]])).toEqual([[0.1, 0.3], [0.5, 0.6]]);
    expect(keptIntervals([[0.1, 0.3], [0.5, 0.6]])).toEqual([[0, 0.1], [0.3, 0.5], [0.6, 1]]);
    expect(keptIntervals([[0, 0.3], [0.31, 1]], 0.05)).toEqual([]);
  });
});

describe('cut erase', () => {
  it('splits a stroke and keeps channel values on both halves', () => {
    const s = lineStroke();
    const parts = cutErase(s, [[0.4, 0.6]], 0.002, () => 'k2')!;
    expect(parts).toHaveLength(2);
    const [a, b] = parts;
    expect(a.id).toBe('k1');
    expect(b.id).toBe('k2');
    // geometry: first half ends at x = 400, second starts at x = 600
    expect(a.curve.points[0]).toBeCloseTo(0, 3);
    expect(a.curve.points[a.curve.points.length - 9]).toBeCloseTo(400, 1);
    expect(b.curve.points[0]).toBeCloseTo(600, 1);
    expect(b.curve.points[b.curve.points.length - 9]).toBeCloseTo(1000, 3);
    // channels: same value at the same place along the original stroke
    expect(width(a, 0)).toBeCloseTo(1, 3);
    expect(width(a, 1)).toBeCloseTo(width(s, 0.4), 3);
    expect(width(a, 0.5)).toBeCloseTo(width(s, 0.2), 2);
    expect(width(b, 0)).toBeCloseTo(width(s, 0.6), 3);
    expect(width(b, 1)).toBeCloseTo(5, 3);
    expect(evaluateCurve1D(b.channels.opacity, 0.5)).toBeCloseTo(evaluateCurve1D(s.channels.opacity, 0.8), 2);
    expect(evaluateCurve1D(a.channels.hue, 1)).toBeCloseTo(evaluateCurve1D(s.channels.hue, 0.4), 1);
    // raw recording split, not lost
    expect(a.raw!.data[(a.raw!.count - 1) * 8]).toBeCloseTo(400, 3);
    expect(b.raw!.data[0]).toBeCloseTo(600, 3);
  });

  it('erasing an end leaves one piece; covering all erases the stroke; nothing covered = unchanged', () => {
    const s = lineStroke();
    const tail = cutErase(s, [[0.8, 1]])!;
    expect(tail).toHaveLength(1);
    expect(width(tail[0], 1)).toBeCloseTo(width(s, 0.8), 3);
    expect(cutErase(s, [[0, 1]])).toEqual([]);
    expect(cutErase(s, [])).toBeNull();
  });

  it('opens closed strokes at the seam and keeps channels', () => {
    const s = lineStroke(true);
    const piece = strokePiece(s, 0.2, 0.5);
    expect(piece.curve.closed).toBe(false);
    expect(width(piece, 0)).toBeCloseTo(width(s, 0.2), 2);
    expect(width(piece, 1)).toBeCloseTo(width(s, 0.5), 2);
  });
});

describe('soft erase', () => {
  it('lowers opacity only under the eraser and leaves other channels alone', () => {
    const s = lineStroke();
    const mask = new Float32Array(MASK_SIZE);
    expect(accumulateMask(mask, lineOutline(), { ax: 500, ay: 0, bx: 500, by: 0, r: 100 }, 0.5)).toBe(true);
    const op = softEraseOpacity(s.channels.opacity, mask, 1);
    expect(evaluateCurve1D(op, 0.5)).toBeCloseTo(0, 2);
    expect(evaluateCurve1D(op, 0.1)).toBeCloseTo(evaluateCurve1D(s.channels.opacity, 0.1), 2);
    expect(evaluateCurve1D(op, 0.9)).toBeCloseTo(evaluateCurve1D(s.channels.opacity, 0.9), 2);
    const half = softEraseOpacity(s.channels.opacity, mask, 0.5);
    expect(evaluateCurve1D(half, 0.5)).toBeCloseTo(0.75 * 0.5, 2);
    // accumulating the same footprint again changes nothing (max, not sum)
    expect(accumulateMask(mask, lineOutline(), { ax: 500, ay: 0, bx: 500, by: 0, r: 100 }, 0.5)).toBe(false);
  });
});
