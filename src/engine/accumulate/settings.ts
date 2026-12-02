/**
 * Accumulation passes (spec "particles" > "Accumulation passes"): pure maths shared by the engine,
 * the render panel and tests. Pass k of frame f always gets the same seed, jitter and sub-frame time,
 * so a frame renders identically however it is reached.
 *
 *   passSeed(k) = hash(projectSeed ^ accSeed, k)       (Hold grain: the same on every frame)
 *   Boil grain also folds floor(frame / hold) into the seed in the particle vertex stage.
 *   density:  every pass at alphaScale = 1/N (with compensation), passes summed  -> N x mean
 *   average:  every pass at full opacity, result = mean
 */
import { hashInts } from '../../core/random';
import { readParam } from '../../core/properties/resolve';
import type { Settings } from '../../core/types';

export type CombineMode = 'density' | 'average';

export interface AccumulationSettings {
  /** 1 = off. */
  passes: number;
  combine: CombineMode;
  /** Keep total ink constant as passes change (density mode). */
  compensate: boolean;
  /** Dot size multiplier while accumulating (smaller dots read as tone with many passes). */
  dotScale: number;
  /** Sub-pixel camera jitter per pass (anti-aliasing). */
  jitter: boolean;
  /** Spread passes over the shutter interval (motion blur). */
  spreadShutter: boolean;
  /** Shutter length in frames (0..1). */
  shutter: number;
  /** Progressive viewport: keep adding passes while the view is idle. */
  viewport: boolean;
  /** Pass limit for the progressive viewport. */
  viewportLimit: number;
  /** Keyable re-roll seed (project level; Looks add their own). */
  seed: number;
}

export const MAX_PASSES = 4096;

const P = (s: Settings, path: string) => readParam<unknown>(s as unknown as Record<string, unknown>, 'settings', `accumulation.${path}`);

/** Project accumulation settings (evaluated settings: keys applied) with optional overrides. */
export function readAccumulation(settings: Settings, override: Partial<AccumulationSettings> = {}): AccumulationSettings {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const s: AccumulationSettings = {
    passes: num(P(settings, 'passes'), 1),
    combine: P(settings, 'combine') === 'average' ? 'average' : 'density',
    compensate: P(settings, 'compensate') !== false,
    dotScale: num(P(settings, 'dotScale'), 1),
    jitter: P(settings, 'jitter') !== false,
    spreadShutter: P(settings, 'spreadShutter') === true,
    shutter: num(P(settings, 'shutter'), 0.5),
    viewport: P(settings, 'viewport') === true,
    viewportLimit: num(P(settings, 'viewportLimit'), 64),
    seed: num(P(settings, 'seed'), 0),
    ...override,
  };
  s.passes = Math.max(1, Math.min(MAX_PASSES, Math.floor(s.passes)));
  s.viewportLimit = Math.max(1, Math.min(MAX_PASSES, Math.floor(s.viewportLimit)));
  s.shutter = Math.max(0, Math.min(1, s.shutter));
  s.dotScale = Math.max(0.01, s.dotScale);
  return s;
}

/** Seed XOR-ed into every hash for pass k. A single, un-reseeded pass keeps seed 0 (the plain look). */
export function passSeed(k: number, passes: number, projectSeed: number, accSeed: number): number {
  if (passes <= 1 && (accSeed >>> 0) === 0) return 0;
  return hashInts((projectSeed ^ accSeed) >>> 0, k) >>> 0;
}

function halton(i: number, base: number): number {
  let f = 1, r = 0;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/** Sub-pixel camera offset of pass k in canvas px (-0.5..0.5), Halton(2,3). No jitter for one pass. */
export function passJitter(k: number, passes: number, enabled: boolean): [number, number] {
  if (!enabled || passes <= 1) return [0, 0];
  return [halton(k + 1, 2) - 0.5, halton(k + 1, 3) - 0.5];
}

/** Evaluation time of pass k (frames): spread over [time, time + shutter) when enabled. */
export function passTime(time: number, k: number, passes: number, s: Pick<AccumulationSettings, 'spreadShutter' | 'shutter'>): number {
  if (!s.spreadShutter || passes <= 1) return time;
  return time + (s.shutter * k) / passes;
}

/** Opacity multiplier for every pass. */
export function passAlphaScale(s: Pick<AccumulationSettings, 'combine' | 'compensate'>, passes: number): number {
  return s.combine === 'density' && s.compensate ? 1 / passes : 1;
}

/**
 * Factor applied to the mean of the accumulated passes when resolving (density = sum of passes).
 * `target` is the pass count the alpha scale was computed for.
 */
export function resolveScale(s: Pick<AccumulationSettings, 'combine'>, target: number): number {
  return s.combine === 'density' ? target : 1;
}

/**
 * Weight of a finished picture (bake image, image-cache image) drawn inside every pass of an N-pass
 * accumulation, so that the resolve returns it exactly once: 1 / resolveScale.
 */
export function passImageWeight(s: Pick<AccumulationSettings, 'combine'>, passes: number): number {
  return 1 / Math.max(1, resolveScale(s, Math.max(1, passes)));
}

/**
 * Pass count the progressive viewport converges to: the project's passes (what a file render uses),
 * capped by the viewport limit for speed. 1 = nothing to accumulate.
 */
export function viewportPasses(s: Pick<AccumulationSettings, 'passes' | 'viewportLimit'>): number {
  return Math.max(1, Math.min(s.passes, s.viewportLimit));
}

/** Translate a projection by a canvas-px offset (applied to clip space: x right, y down in px). */
export function jitterProjection(proj: Float32Array, jx: number, jy: number, canvasW: number, canvasH: number): Float32Array {
  const out = new Float32Array(proj);
  const dx = (2 * jx) / canvasW, dy = (-2 * jy) / canvasH;
  // T(dx,dy) * P : add dx * row3 to row0, dy * row3 to row1 (column-major)
  for (let c = 0; c < 4; c++) {
    out[c * 4] += dx * proj[c * 4 + 3];
    out[c * 4 + 1] += dy * proj[c * 4 + 3];
  }
  return out;
}
