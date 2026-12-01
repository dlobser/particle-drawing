/**
 * Stage 1 of the pipeline: evaluate the document at time t (in frames).
 * Pure function of (document, time): applies keyframe tracks to copies of the targeted objects,
 * computes node world matrices, and lists visible strokes in draw order.
 */
import { mat4 } from 'gl-matrix';
import { evaluateTrackObject, type TrackLike } from '../curves/keyframes';
import { drawingAt } from '../core/defaults';
import { findById } from '../core/lookup';
import { setByPath, clone } from '../core/path';
import { SETTINGS_ID, type CameraNode, type Id, type Layer, type Look, type PDDocument, type SceneNode, type Settings, type Stroke } from '../core/types';
import { activeRenderCameraId } from './scene/cameras';
import { evaluateHierarchy } from './scene/hierarchy';

export interface EvaluatedStroke {
  /** The stroke (a keyed copy if any track targets it, else the document object itself). */
  stroke: Stroke;
  layer: Layer;
  layerIndex: number;
  /** Surface world matrix (x the stroke's own transform if it has one). */
  model: mat4;
  /** True when keyed values were applied (the bake cache treats it as changing every frame). */
  animated: boolean;
}

export interface EvaluatedScene {
  /** Time in frames (fractional allowed). */
  time: number;
  /** Integer frame used for drawing visibility and boil grain. */
  frame: number;
  settings: Settings;
  nodes: Map<Id, SceneNode>;
  worldMatrices: Map<Id, mat4>;
  looks: Map<Id, Look>;
  strokes: EvaluatedStroke[];
  camera?: { node: CameraNode; world: mat4 };
  /** Ids whose evaluated value came from tracks. */
  animatedIds: Set<Id>;
  /**
   * World matrix a stroke's surface-local points live in (surface world, carried by its group;
   * `scene/hierarchy.ts` strokeParentMatrix). Use this instead of `worldMatrices.get(stroke.surface)`.
   */
  strokeParentWorld(stroke: Stroke): mat4;
}

/** A value shown in place of the evaluated one (an edited-but-not-keyed property). */
export interface EvalOverride {
  target: Id;
  /** Property path relative to the target, as in tracks. */
  path: string;
  value: unknown;
}

/**
 * Overrides applied after tracks, only at `frame` (the editor's pending, not-yet-keyed edits, so they
 * show in the viewport immediately). Never set by file renders; other frames are unaffected.
 */
export type EvalOverridesProvider = () => { frame: number; list: readonly EvalOverride[] } | null;
let overridesProvider: EvalOverridesProvider | null = null;
export function setEvaluationOverrides(fn: EvalOverridesProvider | null): void {
  overridesProvider = fn;
}

/** Apply tracks: returns a map id -> keyed copy, and keyed settings. */
function applyTracks(doc: PDDocument, time: number) {
  const copies = new Map<Id, Record<string, unknown>>();
  let settings = doc.settings;
  // Muted tracks are skipped; when any track is soloed only soloed tracks apply.
  const solo = doc.tracks.some((t) => t.solo === true);
  for (const track of doc.tracks) {
    if (!track.keys.length || track.mute === true || (solo && track.solo !== true)) continue;
    const value = evaluateTrackObject(track as TrackLike, time);
    if (value === undefined) continue;
    if (track.target === SETTINGS_ID) {
      if (settings === doc.settings) settings = clone(doc.settings);
      setByPath(settings, track.path, value);
      continue;
    }
    const original = findById(doc, track.target);
    if (!original) continue;
    let copy = copies.get(track.target);
    if (!copy) copies.set(track.target, (copy = clone(original)));
    // Paths are relative to the target object (look style paths included), so set on the copy.
    setByPath(copy, track.path, value);
  }
  const ov = overridesProvider?.();
  if (ov && ov.list.length && Math.abs(ov.frame - time) < 1e-6) {
    for (const o of ov.list) {
      if (o.target === SETTINGS_ID) {
        if (settings === doc.settings) settings = clone(doc.settings);
        setByPath(settings, o.path, clone(o.value));
        continue;
      }
      const original = findById(doc, o.target);
      if (!original) continue;
      let copy = copies.get(o.target);
      if (!copy) copies.set(o.target, (copy = clone(original)));
      setByPath(copy, o.path, clone(o.value));
    }
  }
  return { copies, settings };
}

export function evaluateScene(doc: PDDocument, time: number): EvaluatedScene {
  const { copies, settings } = applyTracks(doc, time);
  const pick = <T>(o: T & { id: Id }): T => (copies.get(o.id) as T | undefined) ?? o;

  const nodes = new Map<Id, SceneNode>();
  for (const n of doc.nodes) nodes.set(n.id, pick(n));

  const strokeById = new Map<Id, Stroke>();
  for (const s of doc.strokes) strokeById.set(s.id, pick(s));
  // Hierarchy + constraints (engine/scene/hierarchy.ts): world = parent.world x local, then constraints.
  const hierarchy = evaluateHierarchy({ nodes, strokes: strokeById, time, fps: settings.fps });
  const worldMatrices = hierarchy.worlds;

  const looks = new Map<Id, Look>();
  for (const l of doc.looks) looks.set(l.id, pick(l));

  const frame = Math.floor(time + 1e-6);
  const strokes: EvaluatedStroke[] = [];
  doc.layers.forEach((layer, layerIndex) => {
    const l = pick(layer);
    if (l.visible === false) return;
    const drawing = drawingAt(layer, frame);
    if (!drawing) return;
    for (const sid of drawing.strokes) {
      const stroke = strokeById.get(sid);
      if (!stroke) continue;
      if (stroke.visible === false) continue;
      const model = hierarchy.strokeModel(stroke);
      strokes.push({ stroke, layer: l, layerIndex, model, animated: copies.has(sid) });
    }
  });

  // Active render camera: camera cut markers (settings.cameraCuts) or the first camera.
  const camId = activeRenderCameraId(doc.nodes, settings, frame);
  const camera = camId ? { node: nodes.get(camId) as CameraNode, world: hierarchy.worldOf(camId) } : undefined;

  const strokeParentWorld = (s: Stroke) => hierarchy.strokeParentWorld(s);
  return { time, frame, settings, nodes, worldMatrices, looks, strokes, camera, animatedIds: new Set(copies.keys()), strokeParentWorld };
}
