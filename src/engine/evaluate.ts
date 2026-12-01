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
import { transformToMatrix } from './transform';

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
  return { copies, settings };
}

export function evaluateScene(doc: PDDocument, time: number): EvaluatedScene {
  const { copies, settings } = applyTracks(doc, time);
  const pick = <T>(o: T & { id: Id }): T => (copies.get(o.id) as T | undefined) ?? o;

  const nodes = new Map<Id, SceneNode>();
  for (const n of doc.nodes) nodes.set(n.id, pick(n));

  const worldMatrices = new Map<Id, mat4>();
  const visiting = new Set<Id>();
  const worldOf = (id: Id): mat4 => {
    const cached = worldMatrices.get(id);
    if (cached) return cached;
    const n = nodes.get(id);
    if (!n || visiting.has(id)) return mat4.create();
    visiting.add(id);
    const local = transformToMatrix(n.transform);
    const world = n.parent ? mat4.multiply(mat4.create(), worldOf(n.parent), local) : local;
    visiting.delete(id);
    worldMatrices.set(id, world);
    return world;
  };
  for (const n of doc.nodes) worldOf(n.id);

  const looks = new Map<Id, Look>();
  for (const l of doc.looks) looks.set(l.id, pick(l));

  const frame = Math.floor(time + 1e-6);
  const strokes: EvaluatedStroke[] = [];
  const strokeById = new Map<Id, Stroke>();
  for (const s of doc.strokes) strokeById.set(s.id, s);
  doc.layers.forEach((layer, layerIndex) => {
    const l = pick(layer);
    if (l.visible === false) return;
    const drawing = drawingAt(layer, frame);
    if (!drawing) return;
    for (const sid of drawing.strokes) {
      const base = strokeById.get(sid);
      if (!base) continue;
      const stroke = pick(base);
      if (stroke.visible === false) continue;
      const surfaceWorld = nodes.has(stroke.surface) ? worldOf(stroke.surface) : mat4.create();
      const own = stroke.transform as Stroke['transform'];
      const model = own ? mat4.multiply(mat4.create(), surfaceWorld, transformToMatrix(own as never)) : surfaceWorld;
      strokes.push({ stroke, layer: l, layerIndex, model, animated: copies.has(sid) });
    }
  });

  const camNode = doc.nodes.find((n) => n.type === 'camera');
  const camera = camNode ? { node: nodes.get(camNode.id) as CameraNode, world: worldOf(camNode.id) } : undefined;

  return { time, frame, settings, nodes, worldMatrices, looks, strokes, camera, animatedIds: new Set(copies.keys()) };
}
