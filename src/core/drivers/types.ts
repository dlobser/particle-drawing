/**
 * Drivers (spec "drivers"): a value's final result is its base (typed number or keyed curve at t)
 * passed through a driver stack. Stored in the file beside tracks:
 *
 *   doc.drivers = [{ id, target, path, stack: [Driver...], members? }]
 *   Driver = { id, type, enabled, amount, mode: 'add' | 'multiply' | 'replace' | 'min' | 'max', ...settings }
 *
 * Each driver turns the value so far `v` into `v + amount * (combine(mode, v, s) - v)` where `s` is
 * the driver's signal; for `add` that is `v + amount * s`, for the other modes `amount` blends
 * from "no effect" (0) to the full combine (1).
 *
 * `members: true` on an entry whose target is a group, surface or layer applies the stack to the
 * same path on every stroke that inherits from it (index / count run over those strokes).
 * A path `channels.<name>` drives a per-stroke channel curve: the stack runs at sample points
 * along the line and the driver also receives `u`.
 */
import type { Curve1D } from '../../curves/curve1d';
import type { CombineMode } from '../channels';
import type { Id } from '../types';

export type DriverMode = CombineMode;
export const DRIVER_MODES: DriverMode[] = ['add', 'multiply', 'replace', 'min', 'max'];

export const DRIVER_TYPES = ['audio', 'noise', 'wave', 'random', 'link', 'index', 'expression'] as const;
export type DriverType = (typeof DRIVER_TYPES)[number];

export const DRIVER_LABELS: Record<DriverType, string> = {
  audio: 'Audio', noise: 'Noise', wave: 'Wave', random: 'Random step', link: 'Link', index: 'Index', expression: 'Expression',
};

export interface DriverBase {
  id: Id;
  type: DriverType;
  enabled: boolean;
  amount: number;
  mode: DriverMode;
  [extra: string]: unknown;
}

export interface AudioDriver extends DriverBase {
  type: 'audio';
  /** Audio track id. */
  track: Id;
  signal: string;
  /** Signal range read as 0..1 (default [0, 1]). */
  rangeIn?: [number, number];
  /** Output range (default [0, 1]). */
  rangeOut?: [number, number];
  /** Response curve 0..1 -> 0..1 between them. */
  curve?: Curve1D;
  /** Frames (positive = follows later). */
  delay?: number;
}

export interface NoiseDriver extends DriverBase {
  type: 'noise';
  /** Wanders per second. */
  frequency: number;
  octaves: number;
  seed: number;
  /** Loop length in frames (0 = no loop). */
  loop: number;
}

export type WaveShape = 'sine' | 'triangle' | 'saw' | 'square' | 'pulse';
export interface WaveDriver extends DriverBase {
  type: 'wave';
  shape: WaveShape;
  /** Period in frames. */
  period: number;
  /** Phase in cycles (0..1). */
  phase: number;
  bias: number;
  /** Pulse: on fraction of the period. */
  duty?: number;
}

export interface RandomDriver extends DriverBase {
  type: 'random';
  /** New value every `hold` frames. */
  hold: number;
  seed: number;
  range: [number, number];
}

export interface LinkDriver extends DriverBase {
  type: 'link';
  /** Source object id and property path. */
  source: Id;
  path: string;
  rangeIn?: [number, number];
  rangeOut?: [number, number];
  curve?: Curve1D;
  /** Frames. */
  delay?: number;
}

export type IndexOrder = 'drawn' | 'outliner' | 'leftRight' | 'random';
export interface IndexDriver extends DriverBase {
  type: 'index';
  /** Curve over 0..1 across the group / selection. */
  curve?: Curve1D;
  order: IndexOrder;
  range: [number, number];
  seed?: number;
}

export interface ExpressionDriver extends DriverBase {
  type: 'expression';
  /** Stored form: object references as @id. */
  expr: string;
}

export type Driver = AudioDriver | NoiseDriver | WaveDriver | RandomDriver | LinkDriver | IndexDriver | ExpressionDriver;

export interface DriverEntry {
  id: Id;
  /** Object id or SETTINGS_ID. */
  target: Id;
  /** Property path relative to the target (as in tracks). */
  path: string;
  stack: Driver[];
  /** Group / surface / layer target: drive this path on every inheriting stroke. */
  members?: boolean;
  [extra: string]: unknown;
}
