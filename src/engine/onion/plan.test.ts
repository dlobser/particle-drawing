import { describe, expect, it } from 'vitest';
import { createDocument, type PDDocument } from '../../core';
import { defaultOnionSettings, falloffOpacity, planGhosts } from './plan';
import { ghostItems } from './ghosts';
import type { StyleItem } from '../styles/registry';

function doc4(): PDDocument {
  const d = createDocument({ frames: 24 });
  d.layers[0].drawings = [0, 2, 4, 6].map((start, i) => ({ id: `d${i}`, start, length: 2, strokes: [`k${i}`] }));
  return d;
}

describe('onion falloff', () => {
  it('defaults to 50 / 25 / 12.5 % over three steps', () => {
    expect(falloffOpacity(1, 3, 0.5, 0.125)).toBeCloseTo(0.5);
    expect(falloffOpacity(2, 3, 0.5, 0.125)).toBeCloseTo(0.25);
    expect(falloffOpacity(3, 3, 0.5, 0.125)).toBeCloseTo(0.125);
  });
});

describe('planGhosts', () => {
  it('steps back by drawings, farthest first, red tint', () => {
    const d = doc4();
    const o = defaultOnionSettings();
    const plans = planGhosts(d, 7, o, d.layers[0].id);
    expect(plans.map((p) => p.offset)).toEqual([-3, -2, -1]);
    expect(plans.map((p) => p.entries[0].drawingId)).toEqual(['d0', 'd1', 'd2']);
    expect(plans[2].opacity).toBeCloseTo(0.5);
    expect(plans[0].tint).toEqual(o.prevTint);
  });

  it('respects per-step toggles and overrides, and next steps', () => {
    const d = doc4();
    const o = { ...defaultOnionSettings(), prev: 3, next: 1, prevOn: [true, false], prevOpacity: [0.9] };
    const plans = planGhosts(d, 3, o, d.layers[0].id);
    expect(plans.map((p) => p.offset).sort()).toEqual([-1, 1]);
    expect(plans.find((p) => p.offset === -1)!.opacity).toBeCloseTo(0.9);
    expect(plans.find((p) => p.offset === 1)!.entries[0].drawingId).toBe('d2');
  });

  it('frames mode skips the drawing shown now; disabled shows nothing', () => {
    const d = doc4();
    const o = { ...defaultOnionSettings(), stepBy: 'frames' as const, prev: 2 };
    const plans = planGhosts(d, 3, o, d.layers[0].id);
    expect(plans.map((p) => [p.offset, p.entries[0].drawingId])).toEqual([[-2, 'd0']]);
    expect(planGhosts(d, 3, { ...o, enabled: false })).toEqual([]);
  });
});

describe('ghostItems', () => {
  const item = (style: Record<string, unknown>): StyleItem => ({
    strokeId: 'k', seed: 1, layerIndex: 0, sampleOffset: 0, sampleCount: 10, length: 1000, meanWidth: 10, meanDensity: 1,
    style: style as never, lookId: 'lk', model: new Float32Array(16),
  });
  it('scales particle density within the budget and swaps looks in line mode', () => {
    const style = { type: 'particles', density: 1 };
    const out = ghostItems(new Map([['particles', [item(style)]]]), 'rendered', 3);
    expect(out.get('particles')![0].style.density).toBeCloseTo(0.6);
    const line = ghostItems(new Map([['particles', [item(style)]]]), 'line', 3);
    expect(line.get('line')).toHaveLength(1);
    expect(line.has('particles')).toBe(false);
  });
});
