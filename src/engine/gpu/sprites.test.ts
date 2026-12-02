import { describe, expect, it } from 'vitest';
import { downsampleRGBA, makeBuiltInSprite } from './sprites';

const meanAlpha = (px: Uint8Array) => {
  let s = 0;
  for (let i = 3; i < px.length; i += 4) s += px[i];
  return s / (px.length / 4) / 255;
};

describe('sprite mips', () => {
  it('box-filtered mips keep the ink of the full-size sprite down to 1 x 1 (small dots are not brighter)', () => {
    for (const kind of ['soft', 'hard', 'square'] as const) {
      let level = { px: makeBuiltInSprite(kind, 256) as Uint8Array, w: 256, h: 256 };
      const ink = meanAlpha(level.px);
      while (level.w > 1) {
        level = downsampleRGBA(level.px, level.w, level.h);
        expect(meanAlpha(level.px)).toBeCloseTo(ink, 1);
      }
      // the old analytic 1 x 1 level of the soft disc was 1.0 (its centre), ~4x its real ink
      if (kind === 'soft') expect(level.px[3] / 255).toBeLessThan(0.35);
      expect(level.px[0]).toBe(255);
    }
  });
});
