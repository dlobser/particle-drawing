import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { liveDotSpacingFor, planDots } from './particlePlan';

describe('brush stroke dot spacing (live = committed)', () => {
  const style = { type: 'particles', density: 0.5, maxDots: 1000000 };
  const look = { styles: [style] };
  const item = { strokeId: 'k', seed: 1, layerIndex: 0, sampleOffset: 0, sampleCount: 10, length: 200, meanWidth: 7, meanDensity: 0.8, style, lookId: 'l', model: mat4.create() };

  it('a surface whose units differ from brush units gets the same number of dots (spacing x k squared)', () => {
    // brush width 10 over a 200-unit gesture on the home plane
    const home = planDots({ ...item, length: 200, liveDotSpacing: liveDotSpacingFor(look, 10) }, style);
    for (const k of [0.25, 0.5, 2]) {
      // the same gesture on a surface with k surface units per brush unit: length and width both scale by k
      const sp = liveDotSpacingFor(look, 10 * k) * k * k;
      const on = planDots({ ...item, length: 200 * k, liveDotSpacing: sp }, style);
      expect(Math.abs(on.count - home.count)).toBeLessThanOrEqual(1);
    }
  });

  it('spacing = 1 / (density x reference width), independent of the mean width', () => {
    const sp = liveDotSpacingFor(look, 10);
    expect(sp).toBeCloseTo(0.2);
    const live = planDots({ ...item, liveDotSpacing: sp, meanWidth: 10, meanDensity: 1 }, style);
    const committed = planDots({ ...item, liveDotSpacing: sp }, style);
    expect(committed).toEqual(live);
    expect(committed.count).toBe(1001);
  });

  it('level of detail widens the spacing over the same length', () => {
    const p = planDots({ ...item, liveDotSpacing: 0.2, lodScale: 0.5 }, style);
    expect(p.spacing).toBeCloseTo(0.4);
    expect(p.count).toBe(501);
  });

  it('falls back to density 1 without a particle style', () => {
    expect(liveDotSpacingFor({ styles: [{ type: 'line' }] }, 4)).toBeCloseTo(0.25);
  });
});

describe('dot counts stay finite (smear regression)', () => {
  const style = { type: 'particles', density: 0.5, maxDots: 1000000 };
  const item = { strokeId: 'k', seed: 1, layerIndex: 0, sampleOffset: 0, sampleCount: 10, length: 200, meanWidth: 7, meanDensity: 0.8, style, lookId: 'l', model: mat4.create() };

  it('a smear stroke (no dotWidth: Number(undefined) is NaN) plans by density x length x width', () => {
    const dotWidth = Number(undefined);
    const spacing = dotWidth > 0 ? liveDotSpacingFor({ styles: [style] }, dotWidth) : undefined;
    expect(spacing).toBeUndefined();
    const p = planDots({ ...item, liveDotSpacing: spacing }, style);
    expect(p.count).toBe(Math.round(0.5 * 200 * 7 * 0.8));
  });

  it('a smeared brush stroke keeps its dots (fixed spacing over the displaced length)', () => {
    const p = planDots({ ...item, length: 260, liveDotSpacing: liveDotSpacingFor({ styles: [style] }, 10) }, style);
    expect(p.count).toBe(Math.floor(260 / 0.2) + 1);
  });

  it('non-finite bake statistics never produce a NaN count', () => {
    for (const bad of [NaN, Infinity]) {
      for (const p of [planDots({ ...item, length: bad }, style), planDots({ ...item, meanWidth: bad }, style), planDots({ ...item, length: bad, liveDotSpacing: 0.2 }, style)]) {
        expect(Number.isFinite(p.count)).toBe(true);
        expect(Number.isFinite(p.spacing)).toBe(true);
      }
    }
  });
});
