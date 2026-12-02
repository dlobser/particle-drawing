/**
 * Tween data on a layer (`layer.tween`) and morph targets on a stroke (`stroke.morph`).
 * The document stores only keys, pairing overrides, per-key types and per-segment settings; the frames
 * between key drawings are computed (engine/tween: a pure function of document and time).
 */
import type { TweenKeySide, TweenKeyType } from '../../curves/tweenTiming';
import type { Curve1D } from '../../curves/curve1d';
import type { Drawing, Id, Layer, RGBA, StrokeCurve } from '../types';

export type MissingMode = 'fade' | 'grow' | 'reveal';
export type LookMode = 'switch' | 'blend';

/** Per key drawing: interpolation through the key (sides may differ = broken). */
export interface TweenKeyData {
  in?: TweenKeyType;
  out?: TweenKeyType;
  inSpeed?: number;
  outSpeed?: number;
}

/** Per segment, stored under the id of the key drawing that starts it. */
export interface TweenSegmentData {
  /** Segment switched off: those frames show the drawings that are there (or nothing). */
  off?: boolean;
  /** Progress remap 0..1 -> 0..1 inside the segment (CurveEditor). */
  timing?: Curve1D;
  /** Move along circular arcs about a pivot (surface-local xyz of the segment's first key strokes). */
  arc?: { pivot: [number, number, number] } | null;
}

/** [stroke id in this key | null, stroke id in the next key | null, reverse: 1 = reversed, -1 = not, absent = auto]. */
export type PairEntry = [Id | null, Id | null, number?];

export interface TweenData {
  enabled: boolean;
  /** Unpaired strokes: fade in/out (default), grow from / shrink to a point, or draw on/off. */
  missing?: MissingMode;
  /** Hold each computed in-between this many frames (2 = on twos). */
  step?: number;
  /** Pin corners while the shape changes (default true). */
  matchCorners?: boolean;
  /** Strokes with different Looks: switch at 50% (default) or blend numeric params of matching styles. */
  lookMode?: LookMode;
  keys?: Record<Id, TweenKeyData>;
  segments?: Record<Id, TweenSegmentData>;
  /** Pairing overrides per segment (keyed by the first key drawing id). Unlisted strokes pair by order. */
  pairs?: Record<Id, PairEntry[]>;
}

export const DEFAULT_KEY_TYPE: TweenKeyType = 'smooth';

export function readTween(layer: Layer | undefined): TweenData | undefined {
  const t = layer?.tween as TweenData | undefined;
  return t && typeof t === 'object' ? t : undefined;
}

export const tweenEnabled = (layer: Layer | undefined) => readTween(layer)?.enabled === true && !layer?.persistent;

/** Baked in-betweens are ordinary drawings that are not keys (`drawing.tweenBaked`). */
export const isKeyDrawing = (d: Drawing) => d.tweenBaked !== true;

/** Key drawings in time order. */
export function tweenKeys(layer: Layer): Drawing[] {
  return layer.drawings.filter(isKeyDrawing).sort((a, b) => a.start - b.start);
}

export function keySides(t: TweenData | undefined, drawingId: Id): { in: TweenKeySide; out: TweenKeySide } {
  const k = t?.keys?.[drawingId];
  return {
    in: { type: k?.in ?? DEFAULT_KEY_TYPE, speed: k?.inSpeed },
    out: { type: k?.out ?? DEFAULT_KEY_TYPE, speed: k?.outSpeed },
  };
}

/** One shape stored on a stroke for morphing (in the stroke's own local space). */
export interface MorphTarget {
  name?: string;
  curve: StrokeCurve;
  channels: Record<string, Curve1D>;
  color: RGBA;
  dotWidth?: number;
  /** 1 = reversed against the previous shape, -1 = not, absent = auto. */
  reverse?: number;
}

export interface MorphData {
  /** 0 = the stroke's own shape, 1 = first target, ... fractional in between (keyable). */
  value: number;
  targets: MorphTarget[];
}

export function readMorph(stroke: object): MorphData | undefined {
  const m = (stroke as { morph?: unknown }).morph as MorphData | undefined;
  return m && Array.isArray(m.targets) && m.targets.length ? m : undefined;
}
