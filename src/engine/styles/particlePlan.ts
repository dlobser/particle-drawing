/** CPU side of the particle style: dot counts and packed look params (pure, testable). */
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import type { StyleItem } from './registry';

const OWNER = 'style:particles';
export const GRAIN_MODES = ['hold', 'flow', 'boil', 'loop'];
export const PLOOK_WORDS = 24;

export interface DotPlan {
  count: number;
  /** Arc-length distance between consecutive dot strata (0 for a dab). */
  spacing: number;
}

/** N = density x length x mean(width) x mean(densityChannel), capped by maxDots (spec "Count"). */
export function planDots(item: StyleItem, style: LookStyle): DotPlan {
  const p = (path: string) => readParam<number>(style, OWNER, path);
  const density = Math.max(0, p('density'));
  const maxDots = Math.max(1, Math.floor(p('maxDots')));
  const L = item.length;
  const W = Math.max(0, item.meanWidth);
  if (density <= 0 || W <= 0) return { count: 0, spacing: 0 };
  if (item.liveDotSpacing && L > 0) {
    const count = Math.min(maxDots, Math.floor(L / item.liveDotSpacing) + 1);
    return { count, spacing: item.liveDotSpacing };
  }
  if (L < 0.5) {
    // a tap: a round dab of dots
    const count = Math.min(maxDots, Math.max(1, Math.round(density * (Math.PI / 4) * W * W * Math.max(0, item.meanDensity))));
    return { count, spacing: 0 };
  }
  const count = Math.min(maxDots, Math.max(1, Math.round(density * L * W * Math.max(0, item.meanDensity))));
  return { count, spacing: L / count };
}

/** Pack one particle style into the PLook struct (see particleShader.ts). */
export function packParticleLook(
  f32: Float32Array, u32: Uint32Array, index: number, style: LookStyle, lutA: number, lutB: number, sprite: number,
): void {
  const p = (path: string) => readParam<number>(style, OWNER, path);
  const o = index * PLOOK_WORDS;
  f32[o] = p('density');
  f32[o + 1] = p('dotSize');
  f32[o + 2] = p('sizeJitter');
  f32[o + 3] = p('opacity');
  f32[o + 4] = p('opacityJitter');
  f32[o + 5] = p('hueJitter');
  f32[o + 6] = p('valueJitter');
  f32[o + 7] = p('minPixelSize');
  f32[o + 8] = p('scatter');
  f32[o + 9] = p('thickness');
  f32[o + 10] = p('depthScatter');
  f32[o + 11] = p('alongJitter');
  u32[o + 12] = Math.max(0, GRAIN_MODES.indexOf(readParam<string>(style, OWNER, 'grain.mode')));
  f32[o + 13] = p('grain.amount');
  f32[o + 14] = p('grain.frequency');
  f32[o + 15] = p('grain.speed');
  f32[o + 16] = p('grain.hold');
  f32[o + 17] = p('grain.loopFrames');
  u32[o + 18] = readParam<boolean>(style, OWNER, 'grain.reroll') ? 1 : 0;
  u32[o + 19] = readParam<boolean>(style, OWNER, 'flipProfile') ? 1 : 0;
  u32[o + 20] = lutA;
  u32[o + 21] = lutB;
  u32[o + 22] = sprite;
  u32[o + 23] = 0;
}
