/**
 * Per-stroke parameter block (one per evaluated stroke per frame) uploaded to group 0 binding 5 as
 * `strokeParams: array<StrokeParams>`; StrokeRec.pslot indexes it (slot 0 = defaults: fully
 * visible, no dashes, used by the live stroke). Packing here, WGSL in reveal.wgsl.ts, CPU mirror
 * in math.ts (kept identical; unit-tested).
 *
 * Layout (vec4 index, 32 x vec4 = 512 bytes):
 *   0  reveal0  [segmentMode 0|1, head, segLength (norm), shapeLength (norm)]
 *   1  reveal1  [direction 0 fwd|1 rev|2 fromCenter|3 toCenter, tailFade (norm), center, targets bitmask]
 *   2  dash0    [enabled, length (units), gap (units), offset total (units, incl. speed x time)]
 *   3  dash1    [count, jitter, seed, pattern entry count]
 *   4-5 pattern multipliers [8]
 *   6  misc     [stroke length (units), has reveal shape, has dash shape, has length/gap curves]
 *   7-10  reveal shape table (16 samples over k 0..1)
 *   11-14 dash shape table (16)
 *   15-18 dash length-along-line table (16, over u)
 *   19-22 dash gap-along-line table (16, over u)
 *   23    reserved
 *   24-27 ext: reserved for forces (next wave)
 *   28-31 ext: reserved for echo (next wave)
 * Shape target bits: 1 width, 2 opacity, 4 scatter, 8 density, 16 dotSize.
 */
import { evaluateCurve1D, resolveSlopes, type Curve1D } from '../../curves/curve1d';
import { readParam } from '../../core/properties/resolve';
import type { Stroke } from '../../core/types';

export const STROKE_PARAM_VEC4S = 32;
export const STROKE_PARAM_FLOATS = STROKE_PARAM_VEC4S * 4;
export const TABLE_SIZE = 16;

export const P_REVEAL0 = 0, P_REVEAL1 = 4, P_DASH0 = 8, P_DASH1 = 12, P_PATTERN = 16, P_MISC = 24;
export const P_SHAPE = 28, P_DSHAPE = 44, P_DLEN = 60, P_DGAP = 76;
export const P_EXT_FORCES = 96, P_EXT_ECHO = 112;

export const TARGET_BITS: Record<string, number> = { width: 1, opacity: 2, scatter: 4, density: 8, dotSize: 16 };
const DIRECTIONS: Record<string, number> = { forward: 0, reverse: 1, fromCenter: 2, toCenter: 3 };

/** Accept ["a","b"], "a b", "a,b". */
export function readList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String).filter(Boolean);
  if (typeof v === 'string') return v.split(/[\s,]+/).filter(Boolean);
  return [];
}

function isConstantOne(c: Curve1D | undefined): boolean {
  return !c || !c.keys?.length || c.keys.every((k) => Math.abs(k[1] - 1) < 1e-6);
}

function writeTable(out: Float32Array, o: number, c: Curve1D | undefined): boolean {
  if (isConstantOne(c)) {
    out.fill(1, o, o + TABLE_SIZE);
    return false;
  }
  const slopes = resolveSlopes(c!.keys);
  for (let i = 0; i < TABLE_SIZE; i++) out[o + i] = evaluateCurve1D(c!, i / (TABLE_SIZE - 1), slopes);
  return true;
}

/** Defaults: fully revealed, no dashes. */
export function writeDefaultParams(out: Float32Array, slot: number): void {
  const o = slot * STROKE_PARAM_FLOATS;
  out.fill(0, o, o + STROKE_PARAM_FLOATS);
  out[o + P_REVEAL0 + 1] = 1; // head
  out[o + P_REVEAL1 + 2] = 0.5;
  for (const t of [P_SHAPE, P_DSHAPE, P_DLEN, P_DGAP]) out.fill(1, o + t, o + t + TABLE_SIZE);
}

/**
 * Pack an evaluated stroke (keyed values already applied) into slot `slot`.
 * @param length baked arc length in units
 * @param seconds time in seconds (dash speed)
 */
export function packStrokeParams(out: Float32Array, slot: number, stroke: Stroke, length: number, seconds: number): void {
  writeDefaultParams(out, slot);
  const o = slot * STROKE_PARAM_FLOATS;
  const S = stroke as unknown as Record<string, unknown>;
  const r = <T>(p: string) => readParam<T>(S, 'stroke', p);
  const len = Math.max(length, 1e-6);
  const toNorm = r<boolean>('reveal.absolute') ? 1 / len : 1;

  if (stroke.reveal !== undefined) {
    out[o + P_REVEAL0] = r<string>('reveal.mode') === 'segment' ? 1 : 0;
    out[o + P_REVEAL0 + 1] = Number(r<number>('reveal.head'));
    out[o + P_REVEAL0 + 2] = Math.max(0, Number(r<number>('reveal.segLength')) * toNorm);
    out[o + P_REVEAL0 + 3] = Math.max(0, Number(r<number>('reveal.shapeLength')) * toNorm);
    out[o + P_REVEAL1] = DIRECTIONS[r<string>('reveal.direction')] ?? 0;
    out[o + P_REVEAL1 + 1] = Math.max(0, Number(r<number>('reveal.tailFade')) * toNorm);
    out[o + P_REVEAL1 + 2] = Number(r<number>('reveal.center'));
    let mask = 0;
    for (const t of readList(r('reveal.shapeTargets'))) mask |= TARGET_BITS[t] ?? 0;
    out[o + P_REVEAL1 + 3] = mask;
    out[o + P_MISC + 1] = writeTable(out, o + P_SHAPE, r<Curve1D>('reveal.shape')) ? 1 : 0;
  }
  if (stroke.dash !== undefined && r<boolean>('dash.enabled')) {
    out[o + P_DASH0] = 1;
    out[o + P_DASH0 + 1] = Math.max(0.01, Number(r<number>('dash.length')));
    out[o + P_DASH0 + 2] = Math.max(0, Number(r<number>('dash.gap')));
    out[o + P_DASH0 + 3] = Number(r<number>('dash.offset')) + Number(r<number>('dash.speed')) * seconds;
    out[o + P_DASH1] = Math.max(0, Math.round(Number(r<number>('dash.count') ?? 0)));
    out[o + P_DASH1 + 1] = Number(r<number>('dash.jitter'));
    out[o + P_DASH1 + 2] = Number(r<number>('dash.seed')) >>> 0;
    const pattern = readList(r('dash.pattern')).map(Number).filter((x) => Number.isFinite(x) && x > 0).slice(0, 8);
    out[o + P_DASH1 + 3] = pattern.length;
    pattern.forEach((m, i) => (out[o + P_PATTERN + i] = m));
    out[o + P_MISC + 2] = writeTable(out, o + P_DSHAPE, r<Curve1D>('dash.shape')) ? 1 : 0;
    const a = writeTable(out, o + P_DLEN, r<Curve1D>('dash.lengthCurve'));
    const b = writeTable(out, o + P_DGAP, r<Curve1D>('dash.gapCurve'));
    out[o + P_MISC + 3] = a || b ? 1 : 0;
  }
  out[o + P_MISC] = len;
}

/** True when the stroke needs a parameter slot (anything not at defaults). */
export function hasStrokeParams(stroke: Stroke): boolean {
  return stroke.reveal !== undefined || (stroke.dash as { enabled?: boolean } | undefined)?.enabled === true;
}
