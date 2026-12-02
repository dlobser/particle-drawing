/**
 * Brush and dynamics grid (spec section "brush"). Pure data + maths: the brush tool feeds raw pen
 * samples in, gets per-sample channel values out, and fits channel curves at pen-up.
 */
import { bakeLUT, fitCurve1D, sampleLUT, type Curve1D } from '../curves/curve1d';
import { RESPONSE_PRESETS, cloneCurve } from '../curves/presets';
import { CHANNEL_IDS, channelInfo, combine, type CombineMode } from './channels';
import { brushAudioValue, type BrushAudio } from './audio/brushInput';
import { hash01, valueNoise1D } from './random';
import type { RGBA } from './types';

export const DYN_INPUTS = [
  'pressure', 'speed', 'tilt', 'azimuth', 'direction', 'twist', 'distance', 'time', 'curvature', 'randomStroke', 'randomSample', 'audio',
] as const;
export type DynInput = (typeof DYN_INPUTS)[number];

export interface DynCell {
  input: DynInput;
  output: string;
  enabled: boolean;
  /** Response curve, x = input 0..1, y = 0..1 then remapped to min..max. */
  curve: Curve1D;
  min: number;
  max: number;
  mode: CombineMode;
}

export interface Brush {
  id: string;
  name: string;
  /** Base full width in units. */
  width: number;
  opacity: number;
  color: RGBA;
  /** Units per second that count as speed 1. */
  speedMax: number;
  /** Capture: minimum screen px between kept samples (0 = every event). */
  sampleSpacing: number;
  /** Fit: max deviation in screen px. */
  fitTolerance: number;
  cornerAngle: number;
  keepRaw: boolean;
  /** Repeat length for the distance input (0 = normalised over the stroke). */
  distanceRepeat: number;
  /** Repeat seconds for the time input (0 = normalised over the stroke). */
  timeRepeat: number;
  /** Frequency of the random (sample) input along the stroke, per unit. */
  randomFrequency: number;
  /** Mouse has no pressure: use this. */
  mousePressure: number;
  /** Cells in grid order. Several cells per output combine in this order. */
  dynamics: DynCell[];
  /** Audio input: the sound between `from` and `to` (s) of an audio track laid from stroke start to end. */
  audio?: BrushAudio;
}

export function createCell(input: DynInput, output: string, fields: Partial<DynCell> = {}): DynCell {
  return {
    input,
    output,
    enabled: true,
    curve: cloneCurve(RESPONSE_PRESETS.linear),
    min: 0,
    max: 1,
    mode: channelInfo(output)?.mode ?? 'multiply',
    ...fields,
  };
}

export function createBrush(fields: Partial<Brush> = {}): Brush {
  return {
    id: 'default',
    name: 'Default',
    width: 10,
    opacity: 1,
    color: [0.08, 0.08, 0.1, 1],
    speedMax: 3000,
    sampleSpacing: 0,
    fitTolerance: 0.5,
    cornerAngle: 60,
    keepRaw: true,
    distanceRepeat: 0,
    timeRepeat: 0,
    randomFrequency: 0.02,
    mousePressure: 0.5,
    dynamics: [
      createCell('pressure', 'width', { min: 0.15, max: 1, curve: cloneCurve(RESPONSE_PRESETS.easeOut) }),
      createCell('speed', 'scatter', { min: 0, max: 6, mode: 'add' }),
      createCell('pressure', 'opacity', { enabled: false, min: 0.3, max: 1 }),
      createCell('speed', 'profileMix', { enabled: false, min: 0, max: 1, mode: 'replace' }),
    ],
    ...fields,
  };
}

/** One raw pen sample in surface-local units. t in milliseconds. */
export interface PenSample {
  x: number;
  y: number;
  z: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  twist: number;
  t: number;
}

export type ChannelValues = Record<string, number>;

const wrap01 = (x: number) => x - Math.floor(x);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const deg = Math.PI / 180;

/** Inputs for one sample, all 0..1. */
export type InputValues = Record<DynInput, number>;

/**
 * Incremental dynamics evaluator: push samples in order, get channel values per sample.
 * Pass `totals` (whole-stroke length/duration) to normalise distance/time exactly as at pen-up;
 * without totals (live drawing) they are normalised against the stroke so far.
 */
export class DynamicsEvaluator {
  private prev?: PenSample;
  private prevDir?: number;
  private distance = 0;
  private speed = 0;
  private curvature = 0;
  private t0 = 0;
  private luts = new Map<DynCell, Float32Array>();
  lastInputs?: InputValues;

  constructor(private brush: Brush, private seed: number, private totals?: { length: number; duration: number }) {
    for (const c of brush.dynamics) if (c.enabled) this.luts.set(c, bakeLUT(c.curve));
  }

  push(s: PenSample): ChannelValues {
    const p = this.prev;
    let step = 0;
    if (!p) this.t0 = s.t;
    else {
      const dx = s.x - p.x, dy = s.y - p.y, dz = s.z - p.z;
      step = Math.hypot(dx, dy, dz);
      this.distance += step;
      const dt = Math.max(1, s.t - p.t) / 1000;
      const inst = step / dt / Math.max(1, this.brush.speedMax);
      this.speed += (clamp01(inst) - this.speed) * 0.3;
      if (step > 1e-6) {
        const dir = Math.atan2(dy, dx);
        if (this.prevDir !== undefined) {
          let turn = Math.abs(dir - this.prevDir);
          if (turn > Math.PI) turn = 2 * Math.PI - turn;
          // radians per unit, scaled so a 20-unit radius turn reads ~1
          const k = clamp01((turn / step) * 20);
          this.curvature += (k - this.curvature) * 0.3;
        }
        this.prevDir = dir;
      }
    }
    this.prev = s;

    const tanX = Math.tan(clamp(s.tiltX, -89.9, 89.9) * deg);
    const tanY = Math.tan(clamp(s.tiltY, -89.9, 89.9) * deg);
    const lean = Math.hypot(tanX, tanY);
    const altitude = Math.atan2(1, lean); // pi/2 upright
    const elapsed = (s.t - this.t0) / 1000;
    const totalLen = this.totals?.length ?? Math.max(this.distance, 1e-6);
    const totalDur = this.totals?.duration ?? Math.max(elapsed, 1e-6);
    const b = this.brush;

    const inputs: InputValues = {
      pressure: clamp01(s.pressure),
      speed: this.speed,
      tilt: clamp01(altitude / (Math.PI / 2)),
      azimuth: lean > 1e-6 ? wrap01(Math.atan2(tanY, tanX) / (2 * Math.PI)) : 0,
      direction: this.prevDir !== undefined ? wrap01(this.prevDir / (2 * Math.PI)) : 0,
      twist: wrap01(s.twist / 360),
      distance: b.distanceRepeat > 0 ? wrap01(this.distance / b.distanceRepeat) : clamp01(this.distance / totalLen),
      time: b.timeRepeat > 0 ? wrap01(elapsed / b.timeRepeat) : clamp01(elapsed / totalDur),
      curvature: this.curvature,
      randomStroke: hash01(this.seed, 1),
      randomSample: valueNoise1D(this.distance * b.randomFrequency, this.seed ^ 0x5bd1e995),
      audio: b.audio ? brushAudioValue(b.audio, clamp01(this.distance / totalLen)) : 0,
    };
    this.lastInputs = inputs;
    return evaluateCells(b, inputs, this.luts);
  }
}

function clamp(x: number, a: number, b: number) {
  return Math.min(b, Math.max(a, x));
}

/** Base value per output before any cell applies. */
export function baseChannelValues(b: Brush): ChannelValues {
  const out: ChannelValues = {};
  for (const id of CHANNEL_IDS) out[id] = channelInfo(id)!.neutral;
  out.width = b.width;
  out.opacity = b.opacity;
  return out;
}

export function evaluateCells(b: Brush, inputs: InputValues, luts?: Map<DynCell, Float32Array>): ChannelValues {
  const out = baseChannelValues(b);
  for (const c of b.dynamics) {
    if (!c.enabled) continue;
    const lut = luts?.get(c) ?? bakeLUT(c.curve);
    const y = sampleLUT(lut, inputs[c.input]);
    const v = c.min + (c.max - c.min) * y;
    out[c.output] = combine(c.mode, out[c.output] ?? 0, v);
  }
  return out;
}

/** Outputs a brush drives (always includes width and opacity). */
export function drivenOutputs(b: Brush): string[] {
  const s = new Set(['width', 'opacity']);
  for (const c of b.dynamics) if (c.enabled) s.add(c.output);
  return [...s];
}

const CHANNEL_TOLERANCE: Record<string, number> = { width: 0.05, hue: 0.5, scatter: 0.05 };

/**
 * Run a whole recording through the dynamics grid and fit one channel curve per driven output
 * over normalised arc length. This is what pen-up and "re-run dynamics" do.
 */
export function buildChannelCurves(samples: readonly PenSample[], brush: Brush, seed: number): Record<string, Curve1D> {
  if (!samples.length) return {};
  let length = 0;
  const along = [0];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], c = samples[i];
    length += Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z);
    along.push(length);
  }
  const duration = Math.max(1e-6, (samples[samples.length - 1].t - samples[0].t) / 1000);
  const ev = new DynamicsEvaluator(brush, seed, { length: Math.max(length, 1e-6), duration });
  const values = samples.map((s) => ev.push(s));
  const us = along.map((d, i) => (length > 0 ? d / length : samples.length > 1 ? i / (samples.length - 1) : 0));
  const out: Record<string, Curve1D> = {};
  for (const ch of drivenOutputs(brush)) {
    const ys = values.map((v) => v[ch]);
    const tol = CHANNEL_TOLERANCE[ch] ?? 0.01;
    const curve = fitCurve1D(us, ys, tol);
    if (curve.keys.length === 1) curve.keys.push([1, curve.keys[0][1]]);
    out[ch] = curve;
  }
  return out;
}
