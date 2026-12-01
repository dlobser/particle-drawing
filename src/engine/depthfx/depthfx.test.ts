import { describe, expect, it } from 'vitest';
import { depthRamp, dofAmplitude, dofFalloff, dofT, loosenessAt, shadeSample, vignetteAt, type DofParams } from './math';
import { depthImageFromSamples } from './depthImage';

const D: DofParams = {
  focusPoint: [0, 0, 0], focusNormal: [0, 0, -1], nearRange: 10, farRange: 110, amountFar: 20, amountNear: 40,
  maxSpread: 1000, minJiggle: 0.1, refDistance: 1000,
};

describe('depth of field (Dark formula)', () => {
  it('dofT is 0 inside the focus range and not clamped above 1', () => {
    expect(dofT(5, 10, 110)).toBe(0);
    expect(dofT(60, 10, 110)).toBeCloseTo(0.5);
    expect(dofT(210, 10, 110)).toBeCloseTo(2);
  });

  it('falloff = lerp(minJiggle, 1, sat(t)^2) + max(0, t - 1)', () => {
    expect(dofFalloff(0, 0.1)).toBeCloseTo(0.1);
    expect(dofFalloff(0.5, 0.1)).toBeCloseTo(0.1 + 0.9 * 0.25);
    expect(dofFalloff(1, 0.1)).toBeCloseTo(1);
    expect(dofFalloff(3, 0.1)).toBeCloseTo(3);
  });

  it('amp = min(amount x falloff, maxSpread) x viewDepth / refDistance, near and far amounts', () => {
    // far side (along the normal): dist 60 -> t 0.5
    const far = dofAmplitude([0, 0, -60], D, 1000);
    expect(far.near).toBe(false);
    expect(far.amp).toBeCloseTo(20 * dofFalloff(0.5, 0.1));
    // near side uses the near amount, and pixelScale doubles at twice the view depth
    const near = dofAmplitude([0, 0, 60], D, 2000);
    expect(near.near).toBe(true);
    expect(near.amp).toBeCloseTo(40 * dofFalloff(0.5, 0.1) * 2);
    // clamp by maxSpread before the pixel scale
    const clamped = dofAmplitude([0, 0, -10000], { ...D, maxSpread: 50 }, 1000);
    expect(clamped.amp).toBeCloseTo(50);
    // look multiplier
    expect(dofAmplitude([0, 0, -60], D, 1000, 0).amp).toBe(0);
  });
});

describe('depth ramp, fog, colour, vignette, looseness', () => {
  it('ramp maps near..far to 0..1', () => {
    expect(depthRamp(500, 1000, 2000)).toBe(0);
    expect(depthRamp(1500, 1000, 2000)).toBeCloseTo(0.5);
    expect(depthRamp(3000, 1000, 2000)).toBe(1);
  });
  it('fog mixes toward the fog colour and fades alpha', () => {
    const s = { rgb: [0, 0, 0], opacity: 1, width: 4, density: 1 };
    shadeSample(0.5, { fog: { color: [1, 1, 1], amount: 1, alphaFade: 1 } }, s);
    expect(s.rgb[0]).toBeCloseTo(0.5);
    expect(s.opacity).toBeCloseTo(0.5);
  });
  it('width and density curves thin far lines', () => {
    const s = { rgb: [0, 0, 0], opacity: 1, width: 4, density: 1 };
    shadeSample(1, { width: { far: 0.5 }, density: { far: 0 } }, s);
    expect(s.width).toBeCloseTo(2);
    expect(s.density).toBe(0);
  });
  it('vignette grows toward the edge, looseness outside the sphere', () => {
    expect(vignetteAt(0, 0, 1)).toBe(0);
    expect(vignetteAt(1, 1, 1)).toBeCloseTo(1);
    expect(loosenessAt([10, 0, 0], [0, 0, 0], 100, 50, 1)).toBe(0);
    expect(loosenessAt([200, 0, 0], [0, 0, 0], 100, 50, 0.7)).toBeCloseTo(0.7);
  });
});

describe('depth image', () => {
  it('keeps the nearest linear depth per pixel', () => {
    const img = depthImageFromSamples(4, 4, [
      { px: [[1.5, 1.5, 100]], radiusPx: 1 },
      { px: [[1.5, 1.5, 50], [3.5, 3.5, 70]], radiusPx: 0.6 },
    ]);
    expect(img[1 * 4 + 1]).toBe(50);
    expect(img[3 * 4 + 3]).toBe(70);
    expect(img[0]).toBe(Infinity);
  });
});
