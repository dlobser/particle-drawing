/**
 * Document model. Plain JSON-compatible data matching the file format (spec section "format").
 * The in-memory document IS the file content: no class instances, no derived caches.
 * Objects may carry fields this build does not know; they are preserved on load/save.
 */
import type { Curve1D } from '../curves/curve1d';
import type { Extrapolation, Keyframe } from '../curves/keyframes';
import type { NurbsCurve } from '../curves/nurbs';
import type { DriverEntry } from './drivers/types';

export type Id = string;
export type Vec3 = [number, number, number];
export type RGBA = [number, number, number, number];

export const FORMAT_NAME = 'particle-drawing';
export const FORMAT_VERSION = '1.0';

/** Reserved target id for project settings in commands and tracks. */
export const SETTINGS_ID = 'settings';

export interface Transform {
  t: Vec3;
  /** Euler rotation in degrees. */
  r: Vec3;
  s: Vec3;
  order: 'XYZ' | 'XZY' | 'YXZ' | 'YZX' | 'ZXY' | 'ZYX';
}

export interface Settings {
  fps: number;
  frames: number;
  width: number;
  height: number;
  background: RGBA;
  /** World units per output pixel on the home plane. 1 by definition of the unit. */
  unitsPerPixelAtHome: number;
  /** Look used by new strokes when nothing else is chosen. */
  defaultLook: Id;
  /** Project accumulation/re-roll seed. */
  seed: number;
  [extra: string]: unknown;
}

/** Any scene node: camera, group, surface, force... Type-specific fields live alongside. */
export interface SceneNode {
  id: Id;
  type: string;
  name: string;
  parent: Id | null;
  transform: Transform;
  visible?: boolean;
  locked?: boolean;
  [extra: string]: unknown;
}

export interface CameraNode extends SceneNode {
  type: 'camera';
  projection: 'perspective' | 'orthographic';
  /** mm, 24 mm-tall sensor (vertical field of view). */
  focalLength: number;
  focusDistance: number;
  aperture: number;
  near: number;
  far: number;
}

export interface SurfaceNode extends SceneNode {
  type: 'surface';
  shape: 'plane' | 'sphere' | 'cylinder';
}

export interface Drawing {
  id: Id;
  /** First frame the drawing is shown. */
  start: number;
  /** Frames it is held. */
  length: number;
  strokes: Id[];
  [extra: string]: unknown;
}

export interface Layer {
  id: Id;
  name: string;
  visible: boolean;
  locked?: boolean;
  opacity?: number;
  drawings: Drawing[];
  [extra: string]: unknown;
}

export interface StrokeCurve {
  type: 'bezier' | 'nurbs';
  closed: boolean;
  /** Number of anchors. */
  count: number;
  /** Inline flat array, 9 per anchor: anchor xyz, handleIn xyz, handleOut xyz (surface-local space).
   *  For type 'nurbs' this is the Bezier equivalent of `nurbs`, kept in sync (see curves/nurbsStroke.ts). */
  points: number[];
  /** Per-anchor handle type for Bezier curves: 'smooth' | 'symmetric' | 'corner' (missing = smooth). */
  pointTypes?: string[];
  /** The NURBS (cvs, weights, knots, degree, closed) when type is 'nurbs'. */
  nurbs?: NurbsCurve;
}

/** Raw pen recording, never modified after capture. */
export interface RawRecording {
  /** Space-separated field names. Default RAW_LAYOUT. */
  layout: string;
  count: number;
  data: number[];
}

export const RAW_LAYOUT = 'x y z pressure tiltX tiltY twist t';
export const RAW_STRIDE = 8;

export interface Stroke {
  id: Id;
  kind: 'ink' | string;
  /** Surface node the curve lives on (its local space). */
  surface: Id;
  look: Id;
  color: RGBA;
  seed: number;
  curve: StrokeCurve;
  raw?: RawRecording;
  /** Channel curves over normalised arc length u in 0..1. Missing channel = default value. */
  channels: Record<string, Curve1D>;
  visible?: boolean;
  [extra: string]: unknown;
}

/** One render style inside a Look. Style-specific params live alongside `type`. */
export interface LookStyle {
  type: string;
  enabled?: boolean;
  [param: string]: unknown;
}

export interface Look {
  id: Id;
  name: string;
  styles: LookStyle[];
  [extra: string]: unknown;
}

/** Shared curve asset (profiles, response curves, reveal shapes). */
export interface CurveAsset extends Curve1D {
  id: Id;
  name?: string;
  [extra: string]: unknown;
}

export interface Track {
  id: Id;
  /** Object id, or SETTINGS_ID. */
  target: Id;
  /** Property path relative to the target, e.g. "reveal.head" or "styles.0.density". */
  path: string;
  keys: Keyframe[];
  /** Before / after the key range: hold (default), loop, loopOffset, pingPong, linear. */
  pre?: Extrapolation;
  post?: Extrapolation;
  /** 'oklab' for colour tracks (perceptual in-betweens). */
  space?: 'linear' | 'oklab';
  /** Muted tracks do not evaluate; if any track is soloed only soloed tracks evaluate. */
  mute?: boolean;
  solo?: boolean;
  /** Locked tracks are not edited by the dope sheet / curve view. */
  lock?: boolean;
  [extra: string]: unknown;
}

export interface Asset {
  id: Id;
  name?: string;
  /** Path inside a package (assets/...). */
  file?: string;
  mime?: string;
  /** Inline data URL, used by single-file .pdraw.json projects. */
  dataUrl?: string;
  [extra: string]: unknown;
}

export interface PDDocument {
  format: typeof FORMAT_NAME;
  version: string;
  settings: Settings;
  nodes: SceneNode[];
  layers: Layer[];
  strokes: Stroke[];
  looks: Look[];
  curves: CurveAsset[];
  tracks: Track[];
  /** Driver stacks beside tracks (core/drivers/types.ts). Missing in older files. */
  drivers?: DriverEntry[];
  assets: Asset[];
  fields: unknown[];
  buffers: unknown[];
  [extra: string]: unknown;
}

/** Names of the top-level arrays that hold id'd objects. */
export type CollectionName = 'nodes' | 'layers' | 'strokes' | 'looks' | 'curves' | 'tracks' | 'assets';
export const COLLECTIONS: CollectionName[] = ['nodes', 'layers', 'strokes', 'looks', 'curves', 'tracks', 'assets'];

export const identityTransform = (): Transform => ({ t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' });

/**
 * A whole transform from a possibly partial one (a stroke keyed on `transform.t.0` only, or a transform
 * written part by part): missing parts / components take the identity values. Returns `t` itself when
 * it is already complete.
 */
export function completeTransform(t: unknown): Transform {
  const id = identityTransform();
  if (!t || typeof t !== 'object') return id;
  const o = t as Partial<Transform>;
  const ok = (v: unknown) => Array.isArray(v) && v.length >= 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
  if (ok(o.t) && ok(o.r) && ok(o.s)) return t as Transform;
  const part = (v: unknown, d: Vec3): Vec3 => d.map((x, i) => {
    const y = Array.isArray(v) ? v[i] : undefined;
    return typeof y === 'number' && Number.isFinite(y) ? y : x;
  }) as Vec3;
  return { ...(o as object), t: part(o.t, id.t), r: part(o.r, id.r), s: part(o.s, id.s), order: o.order ?? 'XYZ' } as Transform;
}
