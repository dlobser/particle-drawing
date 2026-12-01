/**
 * Baked sample layout: 24 floats (6 x vec4) per arc-length sample. Shared by the CPU bake, the
 * GPU sample buffer and every style's WGSL (see shaders/common.wgsl.ts, which must match).
 *
 *  v0: position.xyz (surface-local), width (full width, units)
 *  v1: tangent.xyz, opacity
 *  v2: side.xyz (points to the right of travel), scatter (units)
 *  v3: normal.xyz, profileMix (0 = A, 1 = B)
 *  v4: colour rgba (base colour with hue/saturation/brightness channels applied)
 *  v5: dotSize multiplier, density multiplier, jitter multiplier, s (arc length from start)
 */
export const SAMPLE_FLOATS = 24;
export const SAMPLE_VEC4S = 6;

export const S_POS = 0, S_WIDTH = 3;
export const S_TAN = 4, S_OPACITY = 7;
export const S_SIDE = 8, S_SCATTER = 11;
export const S_NORMAL = 12, S_MIX = 15;
export const S_COLOR = 16;
export const S_DOTSIZE = 20, S_DENSITY = 21, S_JITTER = 22, S_ARC = 23;

export const MIN_SAMPLES = 8;
export const MAX_SAMPLES = 1024;
/** Target spacing between baked samples, in units. */
export const SAMPLE_SPACING = 2;

export interface BakedStroke {
  count: number;
  length: number;
  data: Float32Array;
  meanWidth: number;
  meanDensity: number;
  /** Instance matrices for copies (echo, symmetry); empty = draw once with the model matrix. */
  copies: Float32Array[];
}
