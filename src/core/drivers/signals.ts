/** Driver signal maths (pure): waves, looping noise, random steps, range mapping, combine. */
import { evaluateCurve1D, type Curve1D } from '../../curves/curve1d';
import { combine } from '../channels';
import { newId } from '../ids';
import { hash01 } from '../random';
import type { Driver, DriverMode, DriverType, WaveShape } from './types';

const fract = (x: number) => x - Math.floor(x);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Wave in -1..1 (pulse 0..1) at phase p in cycles. */
export function waveValue(shape: WaveShape, p: number, duty = 0.25): number {
  switch (shape) {
    case 'sine': return Math.sin(2 * Math.PI * p);
    case 'triangle': return 1 - 4 * Math.abs(fract(p + 0.25) - 0.5);
    case 'saw': return 2 * fract(p + 0.5) - 1;
    case 'square': return fract(p) < 0.5 ? 1 : -1;
    case 'pulse': return fract(p) < duty ? 1 : 0;
  }
  return 0;
}

/** Smooth value noise in -1..1; with period > 0 the lattice wraps, so the noise loops. */
export function periodicNoise(x: number, seed: number, period = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const wrap = (k: number) => (period > 0 ? ((k % period) + period) % period : k);
  const a = hash01(seed, wrap(i) | 0), b = hash01(seed, wrap(i + 1) | 0);
  const t = f * f * f * (f * (f * 6 - 15) + 10);
  return (a + (b - a) * t) * 2 - 1;
}

/** Fractal noise, `octaves` layers halving in amplitude; normalised to -1..1. */
export function fbmNoise(seconds: number, frequency: number, octaves: number, seed: number, loopSeconds = 0): number {
  const oct = Math.max(1, Math.min(8, Math.round(octaves)));
  let sum = 0, norm = 0, amp = 1, freq = frequency;
  for (let o = 0; o < oct; o++) {
    const period = loopSeconds > 0 ? Math.max(1, Math.round(freq * loopSeconds)) : 0;
    const x = loopSeconds > 0 ? (seconds / loopSeconds) * period : seconds * freq;
    sum += periodicNoise(x, (seed + o * 7919) >>> 0, period) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm ? sum / norm : 0;
}

/** Random step: a new value in range every `hold` frames. */
export function randomStep(frame: number, hold: number, seed: number, range: [number, number], objectSeed = 0): number {
  const n = Math.floor(frame / Math.max(1, hold));
  return range[0] + (range[1] - range[0]) * hash01(seed >>> 0, n | 0, objectSeed >>> 0);
}

/** Read x through rangeIn (to 0..1), the response curve, then rangeOut. */
export function mapThrough(x: number, rangeIn?: [number, number], curve?: Curve1D, rangeOut?: [number, number]): number {
  if (!rangeIn && !curve && !rangeOut) return x;
  const [a, b] = rangeIn ?? [0, 1];
  let n = b === a ? (x >= b ? 1 : 0) : clamp01((x - a) / (b - a));
  if (curve && curve.keys?.length) n = evaluateCurve1D(curve, n);
  const [lo, hi] = rangeOut ?? [0, 1];
  return lo + (hi - lo) * n;
}

/** One driver step: v + amount * (combine(mode, v, s) - v). */
export function applyDriverStep(v: number, s: number, mode: DriverMode, amount: number): number {
  return v + amount * (combine(mode, v, s) - v);
}

/** A new driver with the defaults of its type. */
export function createDriver(type: DriverType, fields: Partial<Driver> = {}): Driver {
  const base = { id: newId('drv'), enabled: true, amount: 1 };
  let d: Driver;
  switch (type) {
    case 'audio':
      d = { ...base, type, mode: 'add', track: '', signal: 'level', rangeIn: [0, 1], rangeOut: [0, 1], delay: 0 };
      break;
    case 'noise':
      d = { ...base, type, mode: 'add', frequency: 1, octaves: 2, seed: 1, loop: 0 };
      break;
    case 'wave':
      d = { ...base, type, mode: 'add', shape: 'sine', period: 24, phase: 0, bias: 0, duty: 0.25 };
      break;
    case 'random':
      d = { ...base, type, mode: 'add', hold: 6, seed: 1, range: [-1, 1] };
      break;
    case 'link':
      d = { ...base, type, mode: 'replace', source: '', path: '', delay: 0 };
      break;
    case 'index':
      d = { ...base, type, mode: 'replace', order: 'drawn', range: [0, 1], curve: { keys: [[0, 0], [1, 1]] } };
      break;
    case 'expression':
      d = { ...base, type, mode: 'replace', expr: 'value' };
      break;
  }
  return { ...d, ...fields } as Driver;
}
