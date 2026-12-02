import { describe, expect, it } from 'vitest';
import { buildChannelCurves, createBrush, createCell, DynamicsEvaluator, evaluateCells, type PenSample } from './brush';
import { evaluateCurve1D } from '../curves/curve1d';
import { hash01, hashInts, pcgHash } from './random';

const line = (n: number, pressure: (i: number) => number, dtMs = 8, step = 2): PenSample[] =>
  Array.from({ length: n }, (_, i) => ({ x: i * step, y: 0, z: 0, pressure: pressure(i), tiltX: 0, tiltY: 0, twist: 0, t: i * dtMs }));

describe('dynamics grid', () => {
  it('pressure drives width through the response curve and min/max', () => {
    const b = createBrush({ width: 10, dynamics: [createCell('pressure', 'width', { min: 0.2, max: 1 })] });
    const ev = new DynamicsEvaluator(b, 1);
    expect(ev.push(line(1, () => 0)[0]).width).toBeCloseTo(2);
    const ev2 = new DynamicsEvaluator(b, 1);
    expect(ev2.push(line(1, () => 1)[0]).width).toBeCloseTo(10);
  });

  it('speed drives scatter (add mode)', () => {
    const b = createBrush({ dynamics: [createCell('speed', 'scatter', { min: 0, max: 6, mode: 'add' })] });
    const slow = new DynamicsEvaluator(b, 1);
    const fast = new DynamicsEvaluator(b, 1);
    let vs = 0, vf = 0;
    for (const s of line(40, () => 0.5, 16, 0.2)) vs = slow.push(s).scatter;
    for (const s of line(40, () => 0.5, 4, 20)) vf = fast.push(s).scatter;
    expect(vf).toBeGreaterThan(vs);
    expect(vf).toBeLessThanOrEqual(6);
  });

  it('combines multiple cells in grid order', () => {
    const b = createBrush({
      width: 10,
      dynamics: [
        createCell('pressure', 'width', { min: 0, max: 1 }),
        createCell('randomStroke', 'width', { min: 3, max: 3, mode: 'add' }),
      ],
    });
    const inputs = { pressure: 0.5, speed: 0, tilt: 1, azimuth: 0, direction: 0, twist: 0, distance: 0, time: 0, curvature: 0, randomStroke: 0.3, randomSample: 0, audio: 0 };
    expect(evaluateCells(b, inputs).width).toBeCloseTo(10 * 0.5 + 3);
  });

  it('disabled cells do nothing', () => {
    const b = createBrush({ width: 10, dynamics: [createCell('pressure', 'width', { enabled: false })] });
    expect(new DynamicsEvaluator(b, 1).push(line(1, () => 0)[0]).width).toBe(10);
  });

  it('fits channel curves over arc length at pen-up', () => {
    const b = createBrush({ width: 10, dynamics: [createCell('pressure', 'width', { min: 0, max: 1 })] });
    const samples = line(200, (i) => i / 199);
    const ch = buildChannelCurves(samples, b, 3);
    expect(Object.keys(ch).sort()).toEqual(['opacity', 'width']);
    expect(evaluateCurve1D(ch.width, 0)).toBeCloseTo(0, 1);
    expect(evaluateCurve1D(ch.width, 0.5)).toBeCloseTo(5, 0);
    expect(evaluateCurve1D(ch.width, 1)).toBeCloseTo(10, 1);
    expect(ch.width.keys.length).toBeLessThan(20);
    expect(evaluateCurve1D(ch.opacity, 0.5)).toBe(1);
  });
});

describe('deterministic hashing', () => {
  it('is stable across runs', () => {
    expect(pcgHash(0)).toBe(pcgHash(0));
    expect(hashInts(1, 2, 3)).toBe(hashInts(1, 2, 3));
    expect(hashInts(1, 2, 3)).not.toBe(hashInts(1, 2, 4));
    const v = hash01(42, 7);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  });

  it('pcg matches the reference implementation for known inputs', () => {
    // Reference values from the WGSL pcg_hash (Jarzynski & Olano 2020).
    expect(pcgHash(0)).toBe(129708002);
    expect(pcgHash(1)).toBe(2831084092);
  });
});
