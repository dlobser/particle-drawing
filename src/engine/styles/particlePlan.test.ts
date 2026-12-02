import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { liveDotSpacingFor, planDots } from './particlePlan';

describe('brush stroke dot spacing (live = committed)', () => {
  const style = { type: 'particles', density: 0.5, maxDots: 1000000 };
  const look = { styles: [style] };
  const item = { strokeId: 'k', seed: 1, layerIndex: 0, sampleOffset: 0, sampleCount: 10, length: 200, meanWidth: 7, meanDensity: 0.8, style, lookId: 'l', model: mat4.create() };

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
