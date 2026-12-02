/**
 * Whole-stroke channel multipliers (spec: "brush-side values such as a stroke's width, opacity or hue
 * multiplier"): `stroke.channelMul = { width, opacity, ... }` scales the stored channel curves and
 * `stroke.channelOffset.hue` shifts hue. Keyable and drivable like any number; evaluateScene folds
 * them into the evaluated copy's channels so the bake needs no change.
 */
import type { Curve1D, CurveKey } from '../../curves/curve1d';
import { channelNeutral } from '../channels';
import type { Stroke } from '../types';

export const SCALED_CHANNELS = ['width', 'opacity', 'density', 'dotSize', 'scatter', 'saturation', 'brightness'] as const;
export const OFFSET_CHANNELS = ['hue'] as const;

const scale = (c: Curve1D, m: number, add = 0): Curve1D => ({
  ...c,
  keys: c.keys.map((k) => [k[0], k[1] * m + add, k[2] == null ? k[2] : k[2] * m, k[3] == null ? k[3] : k[3] * m] as CurveKey),
});

/** True when the stroke has a multiplier / offset that changes its channels. */
export function hasChannelScale(s: Stroke): boolean {
  const mul = s.channelMul as Record<string, number> | undefined;
  const off = s.channelOffset as Record<string, number> | undefined;
  if (mul) for (const k of SCALED_CHANNELS) if (typeof mul[k] === 'number' && mul[k] !== 1) return true;
  if (off) for (const k of OFFSET_CHANNELS) if (typeof off[k] === 'number' && off[k] !== 0) return true;
  return false;
}

/** Channels with multipliers / offsets applied (a new object; the input is not changed). */
export function scaledChannels(s: Stroke): Record<string, Curve1D> {
  const mul = (s.channelMul ?? {}) as Record<string, number>;
  const off = (s.channelOffset ?? {}) as Record<string, number>;
  const out: Record<string, Curve1D> = { ...s.channels };
  for (const k of SCALED_CHANNELS) {
    const m = mul[k];
    if (typeof m !== 'number' || m === 1) continue;
    const c = out[k] ?? { keys: [[0, channelNeutral(k)], [1, channelNeutral(k)]] };
    out[k] = scale(c, m);
  }
  for (const k of OFFSET_CHANNELS) {
    const a = off[k];
    if (typeof a !== 'number' || a === 0) continue;
    const c = out[k] ?? { keys: [[0, channelNeutral(k)], [1, channelNeutral(k)]] };
    out[k] = scale(c, 1, a);
  }
  return out;
}
