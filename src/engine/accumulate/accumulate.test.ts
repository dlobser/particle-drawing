import { describe, expect, it } from 'vitest';
import { createDocument } from '../../core';
import { jitterProjection, passAlphaScale, passImageWeight, passJitter, passSeed, passTime, readAccumulation, resolveScale, viewportPasses } from './settings';

describe('accumulation settings', () => {
  it('reads defaults and overrides, clamped', () => {
    const doc = createDocument();
    const a = readAccumulation(doc.settings);
    expect(a.passes).toBe(1);
    expect(a.combine).toBe('density');
    expect(a.compensate).toBe(true);
    doc.settings.accumulation = { passes: 99999, combine: 'average', shutter: 3 };
    const b = readAccumulation(doc.settings, { dotScale: 0.5 });
    expect(b.passes).toBe(4096);
    expect(b.combine).toBe('average');
    expect(b.shutter).toBe(1);
    expect(b.dotScale).toBe(0.5);
  });

  it('pass seeds are repeatable, distinct per pass, and 0 for a plain single pass', () => {
    expect(passSeed(0, 1, 7, 0)).toBe(0);
    const s = Array.from({ length: 64 }, (_, k) => passSeed(k, 64, 7, 0));
    expect(new Set(s).size).toBe(64);
    expect(passSeed(5, 64, 7, 0)).toBe(s[5]);
    // the accumulation seed re-rolls every pass; the frame never enters (Hold grain stays steady)
    expect(passSeed(5, 64, 7, 3)).not.toBe(s[5]);
    expect(passSeed(0, 1, 7, 3)).not.toBe(0);
  });

  it('jitter is a fixed sub-pixel sequence (none for one pass)', () => {
    expect(passJitter(0, 1, true)).toEqual([0, 0]);
    expect(passJitter(3, 8, false)).toEqual([0, 0]);
    const j = Array.from({ length: 16 }, (_, k) => passJitter(k, 16, true));
    for (const [x, y] of j) {
      expect(Math.abs(x)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.5);
    }
    const mx = j.reduce((a, [x]) => a + x, 0) / 16;
    expect(Math.abs(mx)).toBeLessThan(0.1);
    expect(passJitter(5, 16, true)).toEqual(j[5]);
  });

  it('spreads passes over the shutter only when asked', () => {
    expect(passTime(10, 3, 4, { spreadShutter: false, shutter: 0.5 })).toBe(10);
    expect(passTime(10, 0, 4, { spreadShutter: true, shutter: 0.5 })).toBe(10);
    expect(passTime(10, 2, 4, { spreadShutter: true, shutter: 0.5 })).toBeCloseTo(10.25);
  });

  it('finished images (bakes, image cache) inside passes resolve back to themselves once', () => {
    for (const combine of ['density', 'average'] as const) {
      for (const N of [1, 16, 64]) {
        // the same image in every pass, averaged over the passes, times the resolve scale = the image
        expect(passImageWeight({ combine }, N) * resolveScale({ combine }, N)).toBeCloseTo(1);
      }
    }
  });

  it('the progressive viewport converges to the render passes (capped by the viewport limit)', () => {
    expect(viewportPasses({ passes: 16, viewportLimit: 64 })).toBe(16);
    expect(viewportPasses({ passes: 1000, viewportLimit: 64 })).toBe(64);
    expect(viewportPasses({ passes: 1, viewportLimit: 64 })).toBe(1);
  });

  it('density keeps total ink with compensation; average is the mean', () => {
    // density: N passes at 1/N, summed (= N x mean)
    expect(passAlphaScale({ combine: 'density', compensate: true }, 10)).toBeCloseTo(0.1);
    expect(resolveScale({ combine: 'density' }, 10)).toBe(10);
    expect(passAlphaScale({ combine: 'density', compensate: false }, 10)).toBe(1);
    expect(passAlphaScale({ combine: 'average', compensate: true }, 10)).toBe(1);
    expect(resolveScale({ combine: 'average' }, 10)).toBe(1);
    // one opaque dot that lands in every pass resolves to the same ink for any N
    for (const N of [1, 10, 1000]) {
      const perPass = 1 * passAlphaScale({ combine: 'density', compensate: true }, N);
      const mean = perPass; // same value every pass
      expect(mean * resolveScale({ combine: 'density' }, N)).toBeCloseTo(1);
    }
  });

  it('jitter shifts clip space by whole canvas pixels', () => {
    const P = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0]); // w = -z
    const J = jitterProjection(P, 0.5, -0.25, 100, 50);
    // point at view z = -2: clip w = 2
    const v = [0, 0, -2, 1];
    const clip = (M: Float32Array) => [0, 1, 2, 3].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r] * v[3]);
    const a = clip(P), b = clip(J);
    const ndcDx = b[0] / b[3] - a[0] / a[3];
    const ndcDy = b[1] / b[3] - a[1] / a[3];
    expect(ndcDx * 50).toBeCloseTo(0.5); // px = ndc * W / 2
    expect(-ndcDy * 25).toBeCloseTo(-0.25);
  });
});
