/** CPU side of the particle style: dot counts and packed look params (pure, testable). */
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import type { StyleItem } from './registry';
import { packEnds } from './particleEnds';

const OWNER = 'style:particles';
export const GRAIN_MODES = ['hold', 'flow', 'boil', 'loop'];
export const FACING = ['camera', 'surface'];
export const ROTATION_MODES = ['fixed', 'random', 'aligned'];
export const PLOOK_WORDS = 48;
export const NO_TABLE = 0xffffffff;

export interface DotPlan {
  count: number;
  /** Arc-length distance between consecutive dot strata (0 for a dab). */
  spacing: number;
}

/**
 * N = density x length x mean(width) x mean(densityChannel), capped by maxDots (spec "Count").
 * `item.lodScale` < 1 draws that fraction (interactive level of detail), stratified over the same length.
 */
export function planDots(item: StyleItem, style: LookStyle, densityScale = 1): DotPlan {
  const p = (path: string) => readParam<number>(style, OWNER, path);
  const density = Math.max(0, p('density')) * densityScale;
  const maxDots = Math.max(1, Math.floor(p('maxDots')));
  const lod = Math.min(1, Math.max(0.001, item.lodScale ?? 1));
  // non-finite bake statistics (a degenerate displaced bake) count as empty, never as NaN dots
  const L = Number.isFinite(item.length) ? item.length : 0;
  const W = Number.isFinite(item.meanWidth) ? Math.max(0, item.meanWidth) : 0;
  if (density <= 0 || W <= 0) return { count: 0, spacing: 0 };
  if (item.liveDotSpacing && L > 0) {
    // fixed spacing (the stroke being drawn and brush strokes after pen-up): dot i sits at the same arc in both,
    // so committing a stroke does not re-lay out its dots; level of detail widens the spacing, the render
    // density multiplier narrows it
    const spacing = item.liveDotSpacing / (lod * Math.max(1e-3, densityScale));
    const count = Math.min(maxDots, Math.floor(L / spacing) + 1);
    return { count, spacing };
  }
  if (L < 0.5) {
    // a tap: a round dab of dots
    const count = Math.min(maxDots, Math.max(1, Math.round(density * (Math.PI / 4) * W * W * Math.max(0, item.meanDensity) * lod)));
    return { count, spacing: 0 };
  }
  const count = Math.min(maxDots, Math.max(1, Math.round(density * L * W * Math.max(0, item.meanDensity) * lod)));
  return { count, spacing: L / count };
}

/**
 * Dot spacing of a brush stroke: 1 / (density x reference width), where the reference width is the brush width at
 * pen-down (`stroke.dotWidth`, surface units) and density is the Look's first particle style's. The live stroke and
 * the committed stroke use the same rule (and the same stratified placement s = (i + r) x spacing), so pen-up
 * shows the same dots.
 */
export function liveDotSpacingFor(look: { styles: LookStyle[] }, refWidth: number): number {
  const ps = look.styles.find((s) => s.type === 'particles');
  const d = ps ? Number(readParam<number>(ps, OWNER, 'density')) : 1;
  return 1 / Math.max(1e-6, d * Math.max(0.1, refWidth));
}

const DEG = Math.PI / 180;

/** Pack one particle style into the PLook struct (see particleShader.ts). */
export function packParticleLook(
  f32: Float32Array, u32: Uint32Array, index: number, style: LookStyle, lutA: number, lutB: number, sprite: number, sizeLut = -1,
): void {
  const p = (path: string) => Number(readParam<number>(style, OWNER, path));
  const e = <T>(path: string) => readParam<T>(style, OWNER, path);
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
  u32[o + 12] = Math.max(0, GRAIN_MODES.indexOf(e<string>('grain.mode')));
  f32[o + 13] = p('grain.amount');
  f32[o + 14] = p('grain.frequency');
  f32[o + 15] = p('grain.speed');
  f32[o + 16] = p('grain.hold');
  f32[o + 17] = p('grain.loopFrames');
  u32[o + 18] = e<boolean>('grain.reroll') ? 1 : 0;
  u32[o + 19] = e<boolean>('flipProfile') ? 1 : 0;
  u32[o + 20] = lutA;
  u32[o + 21] = lutB;
  u32[o + 22] = sprite;
  u32[o + 23] = packEnds(style);
  u32[o + 24] = sizeLut < 0 ? NO_TABLE : sizeLut;
  u32[o + 25] = Math.max(0, FACING.indexOf(e<string>('facing')));
  u32[o + 26] = Math.max(0, ROTATION_MODES.indexOf(e<string>('rotation.mode')));
  f32[o + 27] = p('rotation.angle') * DEG;
  f32[o + 28] = p('rotation.random') * DEG;
  f32[o + 29] = Math.max(0.01, p('stretch.along'));
  f32[o + 30] = Math.max(0.01, p('stretch.across'));
  f32[o + 31] = p('satJitter');
  u32[o + 32] = e<boolean>('conserveInk') ? 1 : 0;
  u32[o + 33] = e<string>('grain.space') === 'world' ? 1 : 0;
  u32[o + 34] = Math.max(1, Math.floor(p('atlas.cols')));
  u32[o + 35] = Math.max(1, Math.floor(p('atlas.rows')));
  u32[o + 36] = e<string>('atlas.mode') === 'flipbook' ? 1 : 0;
  f32[o + 37] = p('atlas.fps');
  f32[o + 38] = p('gradient.amount');
  f32[o + 39] = 0;
  const gl = e<number[]>('gradient.left') ?? [1, 1, 1, 1];
  const gr = e<number[]>('gradient.right') ?? [1, 1, 1, 1];
  for (let i = 0; i < 4; i++) {
    f32[o + 40 + i] = gl[i] ?? 1;
    f32[o + 44 + i] = gr[i] ?? 1;
  }
}

/**
 * Rough covered pixels of a particle item (fill cost): dots x on-screen dot area. `pxPerUnit` is the
 * canvas px per unit at the stroke's depth.
 */
export function estimateFill(count: number, style: LookStyle, pxPerUnit: number, dotScale = 1): number {
  const size = Number(readParam<number>(style, OWNER, 'dotSize')) * dotScale * pxPerUnit;
  const min = Number(readParam<number>(style, OWNER, 'minPixelSize'));
  const s = Math.max(size, min);
  const stretch = Math.max(0.01, Number(readParam<number>(style, OWNER, 'stretch.along'))) * Math.max(0.01, Number(readParam<number>(style, OWNER, 'stretch.across')));
  return count * s * s * stretch;
}
