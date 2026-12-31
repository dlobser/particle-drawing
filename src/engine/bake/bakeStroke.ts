/**
 * Stage 2: bake a stroke to arc-length samples (pure CPU, no GPU).
 * Positions/tangents from the Bezier curve resampled at even arc length, rotation-minimising
 * frames seeded from the surface normal (+Z in surface-local space), and every channel evaluated.
 */
import { strokeArcTable } from '../../curves/nurbsStroke';
import { evaluateCurve1D, resolveSlopes, type Curve1D } from '../../curves/curve1d';
import { channelNeutral } from '../../core/channels';
import type { Stroke } from '../../core/types';
import { applyHsv } from './color';
import { computeFrames } from './frames';
import {
  type BakedStroke, MAX_SAMPLES, MIN_SAMPLES, SAMPLE_FLOATS, SAMPLE_SPACING,
  S_ARC, S_COLOR, S_DENSITY, S_DOTSIZE, S_JITTER, S_MIX, S_NORMAL, S_OPACITY, S_POS, S_SCATTER, S_SIDE, S_TAN, S_WIDTH,
} from './layout';

export const SURFACE_NORMAL: [number, number, number] = [0, 0, 1];

export function sampleCountForLength(length: number): number {
  return Math.min(MAX_SAMPLES, Math.max(MIN_SAMPLES, Math.ceil(length / SAMPLE_SPACING) + 1));
}

/** Evaluates a channel at u, or its neutral value when the stroke has no curve for it. */
export class ChannelReader {
  private slopes = new Map<string, ReturnType<typeof resolveSlopes>>();
  constructor(private channels: Record<string, Curve1D>) {}
  read(id: string, u: number): number {
    const c = this.channels[id];
    if (!c || !c.keys?.length) return channelNeutral(id);
    let s = this.slopes.get(id);
    if (!s) this.slopes.set(id, (s = resolveSlopes(c.keys)));
    return evaluateCurve1D(c, u, s);
  }
}

export function bakeStroke(stroke: Stroke): BakedStroke {
  // Bezier or NURBS through one interface (curves/nurbsStroke.ts).
  const table = strokeArcTable(stroke.curve);
  const count = sampleCountForLength(table.total);
  const r = table.resample(count);
  const normals = new Float32Array(count * 3);
  const sides = new Float32Array(count * 3);
  computeFrames(r.positions, r.tangents, count, SURFACE_NORMAL, normals, sides);

  const data = new Float32Array(count * SAMPLE_FLOATS);
  const ch = new ChannelReader(stroke.channels ?? {});
  const color = stroke.color ?? [0, 0, 0, 1];
  // the scatter channel is in brush units; unitScale converts to this surface's units (width is stored converted)
  const unit = Number(stroke.unitScale) > 0 ? Number(stroke.unitScale) : 1;
  let sumW = 0, sumD = 0;
  for (let i = 0; i < count; i++) {
    const u = count > 1 ? i / (count - 1) : 0;
    const o = i * SAMPLE_FLOATS;
    data[o + S_POS] = r.positions[i * 3];
    data[o + S_POS + 1] = r.positions[i * 3 + 1];
    data[o + S_POS + 2] = r.positions[i * 3 + 2];
    data[o + S_TAN] = r.tangents[i * 3];
    data[o + S_TAN + 1] = r.tangents[i * 3 + 1];
    data[o + S_TAN + 2] = r.tangents[i * 3 + 2];
    data[o + S_SIDE] = sides[i * 3];
    data[o + S_SIDE + 1] = sides[i * 3 + 1];
    data[o + S_SIDE + 2] = sides[i * 3 + 2];
    data[o + S_NORMAL] = normals[i * 3];
    data[o + S_NORMAL + 1] = normals[i * 3 + 1];
    data[o + S_NORMAL + 2] = normals[i * 3 + 2];
    writeChannels(data, o, ch, u, color, u * r.length);
    data[o + S_SCATTER] *= unit;
    sumW += data[o + S_WIDTH];
    sumD += data[o + S_DENSITY];
  }
  return { count, length: r.length, data, meanWidth: sumW / count, meanDensity: sumD / count, copies: [] };
}

/** Write the channel part of one sample (shared with the live-stroke builder). */
export function writeChannels(
  data: Float32Array, o: number, ch: { read(id: string, u: number): number }, u: number, color: readonly number[], arc: number,
): void {
  data[o + S_WIDTH] = Math.max(0, ch.read('width', u));
  data[o + S_OPACITY] = clamp01(ch.read('opacity', u));
  data[o + S_SCATTER] = Math.max(0, ch.read('scatter', u));
  data[o + S_MIX] = clamp01(ch.read('profileMix', u));
  const rgb = applyHsv(color, ch.read('hue', u), ch.read('saturation', u), ch.read('brightness', u));
  data[o + S_COLOR] = rgb[0];
  data[o + S_COLOR + 1] = rgb[1];
  data[o + S_COLOR + 2] = rgb[2];
  data[o + S_COLOR + 3] = color[3] ?? 1;
  data[o + S_DOTSIZE] = Math.max(0, ch.read('dotSize', u));
  data[o + S_DENSITY] = Math.max(0, ch.read('density', u));
  data[o + S_JITTER] = Math.max(0, ch.read('jitter', u));
  data[o + S_ARC] = arc;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
