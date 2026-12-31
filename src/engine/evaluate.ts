/**
 * Stage 1 of the pipeline: evaluate the document at time t (in frames).
 * Pure function of (document, time): applies keyframe tracks to copies of the targeted objects,
 * computes node world matrices, and lists visible strokes in draw order.
 */
import { mat4 } from 'gl-matrix';
import { evaluateTrackObject, type TrackLike } from '../curves/keyframes';
import { drawingAt } from '../core/defaults';
import { findById } from '../core/lookup';
import { resolveProperty } from '../core/properties/resolve';
import { setByPath, clone, getByPath } from '../core/path';
import { evaluateDrivers, hasChannelScale, scaledChannels } from '../core/drivers';
import { completeTransform, SETTINGS_ID, type CameraNode, type Id, type Layer, type Look, type PDDocument, type SceneNode, type Settings, type Stroke } from '../core/types';
import { applyShapeKeys, isShapeTrack, shapeTrackLive, SHAPE_PATH, type ShapeData } from '../core/tween/shapeKeys';
import { isSimpleMode } from '../core/simpleMode';
import { activeRenderCameraId } from './scene/cameras';
import { evaluateHierarchy } from './scene/hierarchy';
import { compView } from '../core/comps/model';
import { evaluateClips, type EvaluatedClip } from './comps/clips';
import type { ClipRender } from './comps/expand';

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
  /** Evaluated (keyed) layers by document index (scene expanders: tweens). */
  layers?: Layer[];
  /** Every evaluated stroke by id, visible or not (keyed copies). */
  strokeById?: Map<Id, Stroke>;
  /** Model matrix of any evaluated stroke (surface world x group x own transform). */
  strokeModel?(stroke: Stroke): mat4;
  /**
   * Simple mode (core/simpleMode.ts): dynamic features are off for this evaluation. Already applied here
   * (no drivers, group reveal, draw-on, accumulation / depth settings, moving grain); scene expanders,
   * modifiers and parameter extensions flagged `dynamic` check it.
   */
  simple?: boolean;
  /**
   * Clips shown at this time by the comp layers (core/comps; engine/comps/clips.ts), bottom layer first.
   * Empty when the comp has no comp layers. evaluateScene only lists them; engine/comps/expand.ts
   * expandClips (run by the engine) turns 'scene' clips into instance strokes in `strokes` and 'render'
   * clips into `clipRenders` (docs/ARCHITECTURE.md "Comps and clips").
   */
  clips?: EvaluatedClip[];
  /** Render clips to draw as images (expandClips; also those inside 'scene' clips). */
  clipRenders?: ClipRender[];
  /** expandClips has run on this scene. */
  clipsExpanded?: boolean;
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
const boolTracks = new WeakMap<object, boolean>();
/** Boolean properties (enabled, visible...) are keyed as 1 / 0; they evaluate stepped and as booleans. */
function isBooleanTrack(doc: PDDocument, track: PDDocument['tracks'][number]): boolean {
  let b = boolTracks.get(track);
  if (b === undefined) boolTracks.set(track, (b = resolveProperty(doc, track.target, track.path)?.def?.type === 'boolean'));
  return b;
}
/** Value of the last key at or before t (the first key before it): a stepped boolean. */
export function steppedBoolean(track: { keys: { t: number; v: unknown }[] }, t: number): boolean {
  let v = track.keys[0].v;
  for (const k of track.keys) if (k.t <= t + 1e-6) v = k.v;
  return typeof v === 'boolean' ? v : Number(v) >= 0.5;
}

function applyTracks(doc: PDDocument, time: number) {
  const copies = new Map<Id, Record<string, unknown>>();
  let settings = doc.settings;
  // Muted tracks are skipped; when any track is soloed only soloed tracks apply.
  const solo = doc.tracks.some((t) => t.solo === true);
  for (const track of doc.tracks) {
    if (!track.keys.length || track.mute === true || (solo && track.solo !== true)) continue;
    if (isShapeTrack(track)) continue; // shape keys: applyShapeTracks
    const value = isBooleanTrack(doc, track) ? steppedBoolean(track, time) : evaluateTrackObject(track as TrackLike, time);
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
    // a partly keyed transform (only `t` keyed, or a stroke without a transform): fill the rest with identity
    if (track.path.startsWith('transform.')) copy.transform = completeTransform(copy.transform);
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

/**
 * Shape keys (core/tween/shapeKeys.ts): a stroke with a `shape` track gets a copy whose curve, channels,
 * colour and dot width are the keyed shape at `time` (or its pending, not-yet-keyed shape: the editor's
 * evaluation override on path `shape` at that frame). Runs after tracks and before drivers, so channel
 * multipliers apply to the evaluated channels. `__bakeKey` = hash of the shape: re-bakes only when it changes
 * (outside the key range the shape holds and the bake / cached images are reused).
 */
function applyShapeTracks(doc: PDDocument, time: number, copies: Map<Id, Record<string, unknown>>) {
  for (const track of doc.tracks) {
    if (!isShapeTrack(track) || !track.keys.length || !shapeTrackLive(doc, track)) continue;
    const original = findById<Stroke>(doc, track.target);
    if (!original || !original.curve) continue;
    let copy = copies.get(track.target) as Stroke | undefined;
    const pending = copy?.[SHAPE_PATH] as ShapeData | undefined;
    if (!copy) copy = clone(original);
    delete copy[SHAPE_PATH];
    const out = applyShapeKeys(copy, track, time, pending && typeof pending === 'object' ? pending : undefined);
    copies.set(track.target, out as unknown as Record<string, unknown>);
  }
}

/** Progress (0..1) of member i of n for a sequence head h with overlap o (0 = one after another). */
export function sequenceShare(h: number, i: number, n: number, overlap = 0): number {
  if (n <= 0) return 1;
  const o = Math.min(0.95, Math.max(0, overlap));
  const d = 1 / (n - (n - 1) * o);
  const start = i * d * (1 - o);
  return Math.min(1, Math.max(0, (h - start) / d));
}

/**
 * Group reveal: a group's `reveal.head` drives its strokes in sequence (drawn order, nested groups
 * included). Each member stroke gets a keyed copy whose `reveal.head` is multiplied by its share.
 */
function applyGroupReveal(doc: PDDocument, copies: Map<Id, Record<string, unknown>>) {
  const pick = (o: { id: Id }) => (copies.get(o.id) as Record<string, unknown> | undefined) ?? (o as unknown as Record<string, unknown>);
  const groups = doc.nodes.filter((n) => n.type === 'group' && pick(n).reveal && typeof pick(n).reveal === 'object');
  if (!groups.length) return;
  const parentOf = new Map(doc.nodes.map((n) => [n.id, n.parent ?? null]));
  const inGroup = (s: Stroke, g: Id) => {
    let cur = (s.group as Id | undefined) ?? null;
    const seen = new Set<Id>();
    while (cur && !seen.has(cur)) {
      if (cur === g) return true;
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    return false;
  };
  for (const g of groups) {
    const r = pick(g).reveal as { head?: number; overlap?: number; order?: string };
    const head = Number.isFinite(r.head) ? (r.head as number) : 1;
    let members = doc.strokes.filter((s) => s.group && inGroup(s, g.id));
    if (r.order === 'reverse') members = members.reverse();
    members.forEach((s, i) => {
      const share = sequenceShare(head, i, members.length, r.overlap ?? 0);
      let copy = copies.get(s.id);
      if (!copy) copies.set(s.id, (copy = clone(s) as unknown as Record<string, unknown>));
      const own = (copy.reveal ?? {}) as Record<string, unknown>;
      const ownHead = typeof own.head === 'number' ? own.head : 1;
      copy.reveal = { ...(copy.reveal === undefined ? { mode: 'whole' } : {}), ...own, head: ownHead * share };
    });
  }
}

/**
 * Drivers (core/drivers): each driven property's keyed value runs through its driver stack; then
 * whole-stroke channel multipliers fold into the copy's channels. Runs after tracks and pending
 * overrides (they are the base) and before group reveal (a driven group head reaches its strokes).
 */
function applyDriverStacks(doc: PDDocument, time: number, copies: Map<Id, Record<string, unknown>>, keyedSettings: Settings, simple = false): Settings {
  let settings = keyedSettings;
  if (doc.drivers?.length && !simple) {
    const baseAt = (target: Id, path: string, t: number) => {
      if (Math.abs(t - time) > 1e-9) return undefined;
      const o = target === SETTINGS_ID ? keyedSettings : copies.get(target);
      return o ? getByPath(o, path) : undefined;
    };
    for (const { target, path, value } of evaluateDrivers(doc, time, { baseAt }).values) {
      if (target === SETTINGS_ID) {
        if (settings === doc.settings) settings = clone(doc.settings);
        setByPath(settings, path, value);
        continue;
      }
      const original = findById(doc, target);
      if (!original) continue;
      let copy = copies.get(target);
      if (!copy) copies.set(target, (copy = clone(original)));
      setByPath(copy, path, value);
    }
  }
  for (const s of doc.strokes) {
    const cur = (copies.get(s.id) as Stroke | undefined) ?? s;
    if (!hasChannelScale(cur)) continue;
    let copy = copies.get(s.id);
    if (!copy) copies.set(s.id, (copy = clone(s) as unknown as Record<string, unknown>));
    copy.channels = scaledChannels(copy as unknown as Stroke);
  }
  return settings;
}

export function evaluateScene(doc: PDDocument, time: number): EvaluatedScene {
  const simple = isSimpleMode(doc.settings);
  const keyed = applyTracks(doc, time);
  const copies = keyed.copies;
  applyShapeTracks(doc, time, copies);
  let settings = applyDriverStacks(doc, time, copies, keyed.settings, simple);
  if (!simple) applyGroupReveal(doc, copies);
  else settings = simpleSettings(settings);
  const pick = <T>(o: T & { id: Id }): T => (copies.get(o.id) as T | undefined) ?? o;

  const nodes = new Map<Id, SceneNode>();
  for (const n of doc.nodes) nodes.set(n.id, pick(n));

  const strokeById = new Map<Id, Stroke>();
  for (const s of doc.strokes) strokeById.set(s.id, simple ? withoutDrawOn(pick(s)) : pick(s));
  // Hierarchy + constraints (engine/scene/hierarchy.ts): world = parent.world x local, then constraints.
  const hierarchy = evaluateHierarchy({ nodes, strokes: strokeById, time, fps: settings.fps });
  const worldMatrices = hierarchy.worlds;

  const looks = new Map<Id, Look>();
  for (const l of doc.looks) looks.set(l.id, simple ? heldLook(pick(l)) : pick(l));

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
  const scene: EvaluatedScene = { time, frame, settings, nodes, worldMatrices, looks, strokes, camera, animatedIds: new Set(copies.keys()), strokeParentWorld, simple };
  scene.layers = doc.layers.map((l) => pick(l));
  scene.strokeById = strokeById;
  scene.strokeModel = (s: Stroke) => hierarchy.strokeModel(s);
  scene.clips = doc.layers.some((l) => l.kind === 'comp')
    ? evaluateClips(doc, scene.layers, time, (c) => pick(c), (id) => (nodes.has(id) ? hierarchy.worldOf(id) : undefined))
    : [];
  for (const expand of sceneExpanders) expand(scene, doc);
  return scene;
}

/**
 * evaluateScene for any comp of the project (core/comps compView: its content with the shared Looks,
 * curves, assets and settings). For the open comp this is exactly evaluateScene(doc, time).
 * Undefined for an unknown comp id.
 */
export function evaluateComp(doc: PDDocument, compId: Id, time: number): EvaluatedScene | undefined {
  const view = compView(doc, compId);
  return view ? evaluateScene(view, time) : undefined;
}

// ---- simple mode (core/simpleMode.ts): what evaluation itself switches off

/** Accumulation passes / motion blur / progressive viewport and depth effects off (shallow copies). */
function simpleSettings(settings: Settings): Settings {
  const acc = settings.accumulation as Record<string, unknown> | undefined;
  const depth = settings.depth as Record<string, unknown> | undefined;
  const accOn = !!acc && ((typeof acc.passes === 'number' && acc.passes > 1) || acc.viewport === true || acc.spreadShutter === true);
  const depthOn = depth?.enabled === true;
  if (!accOn && !depthOn) return settings;
  const out = { ...settings };
  if (accOn) out.accumulation = { ...acc, passes: 1, viewport: false, spreadShutter: false };
  if (depthOn) out.depth = { ...depth, enabled: false };
  return out;
}

/** Draw-on off: the line is fully drawn (a shallow copy without `reveal`; the document keeps it). */
function withoutDrawOn(s: Stroke): Stroke {
  if (s.reveal === undefined) return s;
  const out = { ...s };
  delete out.reveal;
  return out;
}

/** Moving grain held (particles `grain.mode` hold, the default) and scrolling ribbon textures stopped. */
function heldLook(look: Look): Look {
  let styles: Look['styles'] | null = null;
  look.styles.forEach((st, i) => {
    const grain = st.grain as Record<string, unknown> | undefined;
    let next = st;
    if (st.type === 'particles' && grain?.mode !== undefined && grain.mode !== 'hold') next = { ...st, grain: { ...grain, mode: 'hold' } };
    if (st.type === 'ribbon' && typeof st.uScroll === 'number' && st.uScroll !== 0) next = { ...st, uScroll: 0 };
    if (next !== st) (styles ??= look.styles.slice())[i] = next;
  });
  return styles ? { ...look, styles } : look;
}

/**
 * Scene expanders run at the end of evaluateScene and may append evaluated strokes (echo copies:
 * engine/modifiers/echo.mod.ts). Registered by the modules themselves; must stay pure.
 */
export const sceneExpanders: ((scene: EvaluatedScene, doc: PDDocument) => void)[] = [];
