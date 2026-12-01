import { describe, expect, it } from 'vitest';
import { bakeLUT, buildInverseCDF, evaluateCurve1D, fitCurve1D, sampleLUT, type Curve1D } from './curve1d';
import { PROFILE_PRESETS, RESPONSE_PRESETS } from './presets';

describe('Curve1D', () => {
  it('passes through keys and holds outside range', () => {
    const c: Curve1D = { keys: [[0, 0], [0.5, 1], [1, 0.2]] };
    expect(evaluateCurve1D(c, 0)).toBe(0);
    expect(evaluateCurve1D(c, 0.5)).toBe(1);
    expect(evaluateCurve1D(c, -1)).toBe(0);
    expect(evaluateCurve1D(c, 2)).toBeCloseTo(0.2);
  });

  it('auto slopes do not overshoot (monotone)', () => {
    const c: Curve1D = { keys: [[0, 0], [0.1, 1], [0.9, 1.01], [1, 0]] };
    for (let x = 0; x <= 1; x += 0.01) {
      const y = evaluateCurve1D(c, x);
      expect(y).toBeLessThanOrEqual(1.0100001);
      expect(y).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('linear preset is identity and step holds', () => {
    for (const x of [0, 0.2, 0.7, 1]) expect(evaluateCurve1D(RESPONSE_PRESETS.linear, x)).toBeCloseTo(x);
    expect(evaluateCurve1D(RESPONSE_PRESETS.step, 0.49)).toBe(0);
    expect(evaluateCurve1D(RESPONSE_PRESETS.step, 0.51)).toBe(1);
    expect(evaluateCurve1D({ keys: [[0, 0], [1, 1]], interp: 'linear' }, 0.3)).toBeCloseTo(0.3);
  });

  it('bakes a 256-entry LUT that matches evaluation', () => {
    const c = RESPONSE_PRESETS.S;
    const lut = bakeLUT(c);
    expect(lut.length).toBe(256);
    expect(lut[0]).toBeCloseTo(0);
    expect(lut[255]).toBeCloseTo(1);
    expect(sampleLUT(lut, 0.37)).toBeCloseTo(evaluateCurve1D(c, 0.37), 3);
  });
});

describe('inverse CDF', () => {
  const hist = (lut: Float32Array, bins: number) => {
    const h = new Array(bins).fill(0);
    for (let i = 0; i < 20000; i++) {
      const v = sampleLUT(lut, (i + 0.5) / 20000);
      h[Math.min(bins - 1, Math.floor(((v + 1) / 2) * bins))]++;
    }
    return h;
  };

  it('even profile maps uniformly onto -1..1', () => {
    const lut = buildInverseCDF(PROFILE_PRESETS.even);
    expect(lut[0]).toBeCloseTo(-1, 2);
    expect(lut[255]).toBeCloseTo(1, 2);
    expect(lut[128]).toBeCloseTo(0, 1);
    const h = hist(lut, 4);
    for (const b of h) expect(b).toBeGreaterThan(4500);
  });

  it('centre profile concentrates dots in the middle', () => {
    const h = hist(buildInverseCDF(PROFILE_PRESETS.centre), 4);
    expect(h[1] + h[2]).toBeGreaterThan(2 * (h[0] + h[3]));
  });

  it('edges profile concentrates dots at the edges', () => {
    const h = hist(buildInverseCDF(PROFILE_PRESETS.edges), 4);
    expect(h[0] + h[3]).toBeGreaterThan(h[1] + h[2]);
  });

  it('one-sided profile is asymmetric', () => {
    const h = hist(buildInverseCDF(PROFILE_PRESETS.oneSided), 2);
    expect(h[0]).toBeGreaterThan(h[1] * 2);
  });

  it('is monotone and falls back to uniform for an all-zero profile', () => {
    const lut = buildInverseCDF(PROFILE_PRESETS.hollow);
    for (let i = 1; i < lut.length; i++) expect(lut[i]).toBeGreaterThanOrEqual(lut[i - 1] - 1e-6);
    const z = buildInverseCDF({ keys: [[0, 0], [1, 0]] });
    expect(z[0]).toBeCloseTo(-1);
    expect(z[255]).toBeCloseTo(1);
  });
});

describe('fitCurve1D', () => {
  it('reduces samples within tolerance', () => {
    const xs = Array.from({ length: 200 }, (_, i) => i / 199);
    const ys = xs.map((x) => Math.sin(x * Math.PI) * 10);
    const c = fitCurve1D(xs, ys, 0.05);
    expect(c.keys.length).toBeLessThan(60);
    for (let i = 0; i < xs.length; i++) expect(Math.abs(evaluateCurve1D(c, xs[i]) - ys[i])).toBeLessThan(0.1);
  });
});
