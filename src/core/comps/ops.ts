/**
 * Comp and clip operations (pure: no DOM, no store). Each mutates the document and is made undoable by
 * the commands in core/comps/commands.ts (`compEdit`), which snapshot array membership, not object
 * fields. So these functions are **copy-on-write for objects**: they add, remove and replace objects in
 * arrays (layers, clips, tracks, comps, ...) and never change a field of an existing object. Invalid
 * input throws CompOpError before anything is changed.
 *
 * Clip operations work on the open comp (the document's top level). Comp operations work on any comp.
 */
import { createDocument } from '../defaults';
import { newId } from '../ids';
import type { Clip, Comp, CompLayer, Id, Layer, PDDocument, SceneNode, Settings, Stroke, Track } from '../types';
import type { DriverEntry } from '../drivers/types';
import { canDeleteComp, canPlaceComp } from './graph';
import {
  COMP_CONTENT_KEYS, COMP_SETTINGS_KEYS, clipEnd, clipRangeFree, compFrames, createClip, createCompLayer, ensureComps, findComp,
  isCompLayer, layerClips, rootDocument, sortClips,
} from './model';
import { collectIds, freshIdMap, referencedIds, remapIds } from './refs';
import { clipLinearTime, clipReversed } from './time';

export class CompOpError extends Error {}

const fail = (msg: string): never => {
  throw new CompOpError(msg);
};

// ---------------------------------------------------------------- helpers

/** Where a clip of the open comp lives. */
export function findClip(doc: PDDocument, clipId: Id): { layer: CompLayer; index: number; clip: Clip } | undefined {
  for (const layer of doc.layers) {
    if (!isCompLayer(layer)) continue;
    const index = layerClips(layer).findIndex((c) => c.id === clipId);
    if (index >= 0) return { layer, index, clip: layer.clips[index] };
  }
  return undefined;
}

function requireClip(doc: PDDocument, clipId: Id) {
  return findClip(doc, clipId) ?? fail(`No clip ${clipId} in the open comp`);
}

/** Replace a clip object (copy-on-write) and keep the layer sorted. */
function putClip(layer: CompLayer, index: number, next: Clip): void {
  layer.clips[index] = next;
  sortClips(layer);
}

function clipNeighbours(layer: Layer, clip: Clip): { prevEnd: number; nextStart: number } {
  let prevEnd = -Infinity, nextStart = Infinity;
  for (const c of layerClips(layer)) {
    if (c.id === clip.id) continue;
    if (clipEnd(c) <= clip.start && clipEnd(c) > prevEnd) prevEnd = clipEnd(c);
    if (c.start >= clipEnd(clip) && c.start < nextStart) nextStart = c.start;
  }
  return { prevEnd, nextStart };
}

/**
 * The free start nearest to `start` for a clip of `length` on a layer (ignoring `except`), or undefined
 * when no gap is long enough. For drags: move the clip to `nearestFreeStart(...)`.
 */
export function nearestFreeStart(layer: Layer, start: number, length: number, except?: Id): number | undefined {
  if (clipRangeFree(layer, start, length, except)) return start;
  const others = layerClips(layer).filter((c) => c.id !== except).sort((a, b) => a.start - b.start);
  const candidates: number[] = [];
  for (const c of others) candidates.push(clipEnd(c), c.start - length);
  let best: number | undefined;
  for (const s of candidates) {
    if (!clipRangeFree(layer, s, length, except)) continue;
    if (best === undefined || Math.abs(s - start) < Math.abs(best - start)) best = s;
  }
  return best;
}

/** Replace tracks targeting `target` with copies whose keys moved by dt frames. */
function shiftTargetKeys(doc: PDDocument, target: Id, dt: number): void {
  if (!dt) return;
  doc.tracks.forEach((tr, i) => {
    if (tr.target === target) doc.tracks[i] = { ...tr, keys: tr.keys.map((k) => ({ ...k, t: k.t + dt })) };
  });
}

/** Copy the tracks (and driver entries) of `from` onto `to`, keys moved by dt. */
function copyTargetAnimation(doc: PDDocument, from: Id, to: Id, dt: number): void {
  for (const tr of doc.tracks.filter((t) => t.target === from)) {
    const c = JSON.parse(JSON.stringify(tr)) as Track;
    c.id = newId('tr');
    c.target = to;
    for (const k of c.keys) {
      k.t += dt;
      if (k.id) k.id = newId('ky');
    }
    doc.tracks.push(c);
  }
  for (const d of (doc.drivers ?? []).filter((e) => e.target === from)) {
    const c = JSON.parse(JSON.stringify(d)) as DriverEntry;
    c.id = newId('dr');
    c.target = to;
    (doc.drivers ??= []).push(c);
  }
}

/** Remove tracks and driver entries targeting any of `ids` (in place). */
function dropTargetAnimation(tracks: Track[] | undefined, drivers: DriverEntry[] | undefined, ids: ReadonlySet<Id>): void {
  if (tracks) for (let i = tracks.length - 1; i >= 0; i--) if (ids.has(tracks[i].target)) tracks.splice(i, 1);
  if (drivers) for (let i = drivers.length - 1; i >= 0; i--) if (ids.has(drivers[i].target)) drivers.splice(i, 1);
}

// ---------------------------------------------------------------- comps

export interface NewCompOptions {
  name?: string;
  width?: number;
  height?: number;
  frames?: number;
  background?: Settings['background'];
  /** First drawing's exposure (the editor uses 1, TVPaint style; default the whole comp). */
  exposure?: number;
}

/**
 * A new, closed comp with a render camera, a Home Plane and one empty layer (like a new project).
 * Size, length and background default to the open comp's.
 */
export function newCompOp(doc: PDDocument, opts: NewCompOptions = {}): Comp {
  ensureComps(doc);
  const s = doc.settings;
  const fresh = createDocument({ width: opts.width ?? s.width, height: opts.height ?? s.height, frames: opts.frames ?? s.frames, fps: s.fps, exposure: opts.exposure });
  const settings: Partial<Settings> = { frames: fresh.settings.frames, width: fresh.settings.width, height: fresh.settings.height, background: [...(opts.background ?? s.background)] as Settings['background'] };
  const comp: Comp = {
    id: newId('cmp'),
    name: opts.name ?? uniqueCompName(doc, 'Comp'),
    settings,
    nodes: fresh.nodes,
    layers: fresh.layers,
    strokes: [],
    tracks: [],
    drivers: [],
    fields: [],
  };
  doc.comps!.push(comp);
  return comp;
}

/** "Comp 2", "Comp 3" ... a name no comp has yet. */
export function uniqueCompName(doc: PDDocument, base: string): string {
  const names = new Set((rootDocument(doc).comps ?? []).map((c) => c.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** The content of a comp as stored data (a closed comp's entry; for the open comp, from the top level). */
function compContent(doc: PDDocument, id: Id): Comp {
  const comp = findComp(doc, id) ?? fail(`No comp ${id}`);
  if (doc.openComp !== id) return comp;
  const out: Comp = { ...comp };
  for (const k of COMP_CONTENT_KEYS) if (doc[k] !== undefined) (out as Record<string, unknown>)[k] = doc[k];
  const settings: Record<string, unknown> = {};
  for (const k of COMP_SETTINGS_KEYS) if (doc.settings[k] !== undefined) settings[k] = doc.settings[k];
  out.settings = settings as Partial<Settings>;
  return out;
}

/**
 * Duplicate a comp (open or closed) as a new closed comp right after it: a deep copy where every id
 * inside it is new (strokes, nodes, layers, drawings, clips, tracks, keys ...) and every reference to
 * those ids is rewritten. References to shared things (Looks, curves, assets, other comps) are kept.
 */
export function duplicateCompOp(doc: PDDocument, id: Id, name?: string): Comp {
  ensureComps(doc);
  const src = compContent(doc, id);
  const content: Record<string, unknown> = {};
  for (const k of COMP_CONTENT_KEYS) if (src[k] !== undefined) content[k] = src[k];
  content.settings = src.settings ?? {};
  const map = freshIdMap(collectIds(content));
  const copy = remapIds(content, map) as Comp;
  copy.id = newId('cmp');
  copy.name = name ?? uniqueCompName(doc, `${src.name} copy`);
  const comps = doc.comps!;
  comps.splice(comps.findIndex((c) => c.id === id) + 1, 0, copy);
  return copy;
}

export function renameCompOp(doc: PDDocument, id: Id, name: string): void {
  ensureComps(doc);
  const comps = doc.comps!;
  const i = comps.findIndex((c) => c.id === id);
  if (i < 0) fail(`No comp ${id}`);
  comps[i] = { ...comps[i], name };
}

export function setMainCompOp(doc: PDDocument, id: Id): void {
  ensureComps(doc);
  if (!findComp(doc, id)) fail(`No comp ${id}`);
  doc.mainComp = id;
}

/**
 * Delete a closed comp. If clips use it, `removeClips` must be true: those clips (in every comp) and their
 * tracks / driver entries go too. The open comp and the last comp cannot be deleted.
 */
export function deleteCompOp(doc: PDDocument, id: Id, opts: { removeClips?: boolean } = {}): void {
  ensureComps(doc);
  const check = canDeleteComp(doc, id, opts.removeClips === true);
  if (!check.ok) fail(check.reason ?? 'Cannot delete comp');
  const byComp = new Map<Id, Set<Id>>();
  for (const u of check.users) {
    let s = byComp.get(u.compId);
    if (!s) byComp.set(u.compId, (s = new Set()));
    s.add(u.clipId);
  }
  for (const [compId, clipIds] of byComp) {
    const open = compId === doc.openComp;
    const comp = findComp(doc, compId)!;
    const layers = open ? doc.layers : comp.layers ?? [];
    for (const layer of layers) {
      if (!isCompLayer(layer)) continue;
      for (let i = layer.clips.length - 1; i >= 0; i--) if (clipIds.has(layer.clips[i].id)) layer.clips.splice(i, 1);
    }
    dropTargetAnimation(open ? doc.tracks : comp.tracks, open ? doc.drivers : comp.drivers, clipIds);
  }
  const comps = doc.comps!;
  comps.splice(comps.findIndex((c) => c.id === id), 1);
  if (doc.mainComp === id) doc.mainComp = comps[0].id;
}

// ---------------------------------------------------------------- clips

export interface AddClipOptions {
  /** Comp to place. */
  comp: Id;
  /** Parent frame the clip starts at. */
  start: number;
  /** Parent frames (default: the inner comp's length at speed 1). */
  length?: number;
  /** Comp layer to put it on. A drawing layer, or a comp layer busy at that range, gets a new comp layer above it. */
  layerId?: Id;
  /** Other clip fields (mode, speed, transform ...). */
  fields?: Partial<Clip>;
}

/**
 * Place a clip of `opts.comp` in the open comp. Creates a comp layer when needed (named after the comp):
 * above `layerId`, or at the top. Throws when the placement would make a cycle (canPlaceComp).
 */
export function addClipOp(doc: PDDocument, opts: AddClipOptions): { layerId: Id; clip: Clip } {
  const open = ensureComps(doc);
  if (!canPlaceComp(doc, open, opts.comp)) fail(findComp(doc, opts.comp) ? 'That comp contains this one (a comp cannot hold itself)' : `No comp ${opts.comp}`);
  const length = Math.max(1, Math.round(opts.length ?? compFrames(doc, opts.comp) / Math.max(1e-6, Math.abs(opts.fields?.speed ?? 1))));
  const clip = createClip(opts.comp, opts.start, length, opts.fields);
  clip.length = length;
  const at = opts.layerId ? doc.layers.findIndex((l) => l.id === opts.layerId) : -1;
  let layer = at >= 0 ? doc.layers[at] : undefined;
  if (!isCompLayer(layer) || !clipRangeFree(layer, clip.start, clip.length)) {
    const fresh = createCompLayer(findComp(doc, opts.comp)?.name ?? 'Comp layer');
    doc.layers.splice(at >= 0 ? at + 1 : doc.layers.length, 0, fresh);
    layer = fresh;
  }
  const cl = layer as CompLayer;
  cl.clips.push(clip);
  sortClips(cl);
  return { layerId: cl.id, clip };
}

/**
 * Move a clip to a new start (and optionally onto another comp layer of the open comp). Its keys move with
 * it. Throws when the range is taken (use nearestFreeStart for drags).
 */
export function moveClipOp(doc: PDDocument, clipId: Id, start: number, opts: { layerId?: Id } = {}): void {
  const { layer, index, clip } = requireClip(doc, clipId);
  const target = opts.layerId ? doc.layers.find((l) => l.id === opts.layerId) : layer;
  if (!isCompLayer(target)) fail('Clips go on comp layers');
  const to = target as CompLayer;
  if (!clipRangeFree(to, start, clip.length, clip.id)) fail('Another clip is there');
  const next = { ...clip, start };
  if (to === layer) putClip(layer, index, next);
  else {
    layer.clips.splice(index, 1);
    to.clips.push(next);
    sortClips(to);
  }
  shiftTargetKeys(doc, clip.id, start - clip.start);
}

/**
 * Trim a clip's start or end to `frame` (parent frames) without moving its content: trimming the start
 * of a forward clip advances `srcIn`, the end of a reversed clip likewise. Clamped to the neighbouring
 * clips and to a length of at least 1. Keys stay where they are.
 */
export function trimClipOp(doc: PDDocument, clipId: Id, edge: 'start' | 'end', frame: number): void {
  const { layer, index, clip } = requireClip(doc, clipId);
  const { prevEnd, nextStart } = clipNeighbours(layer, clip);
  const s = Math.abs(clip.speed);
  const rev = clipReversed(clip);
  if (edge === 'start') {
    const start = Math.min(clipEnd(clip) - 1, Math.max(prevEnd, frame));
    const d = start - clip.start;
    putClip(layer, index, { ...clip, start, length: clip.length - d, srcIn: rev ? clip.srcIn : clip.srcIn + d * s });
  } else {
    const end = Math.max(clip.start + 1, Math.min(nextStart, frame));
    const length = end - clip.start;
    putClip(layer, index, { ...clip, length, srcIn: rev ? clip.srcIn + (clip.length - length) * s : clip.srcIn });
  }
}

/**
 * Set a clip's length by changing its speed (time stretch): the same source span plays over `length`
 * parent frames. The start stays; the end is clamped at the next clip.
 */
export function stretchClipOp(doc: PDDocument, clipId: Id, length: number): void {
  const { layer, index, clip } = requireClip(doc, clipId);
  const { nextStart } = clipNeighbours(layer, clip);
  const len = Math.max(1, Math.min(Math.round(length), nextStart - clip.start));
  const span = clip.length * Math.abs(clip.speed);
  const mag = span / len;
  putClip(layer, index, { ...clip, length: len, speed: clip.speed < 0 ? -mag : mag });
}

/**
 * Set a clip's speed (inner frames per parent frame; negative = reversed). The source span stays, so the
 * length becomes span / |speed| (clamped at the next clip, which shortens the span). Speed 0 is refused.
 */
export function setClipSpeedOp(doc: PDDocument, clipId: Id, speed: number): void {
  if (!Number.isFinite(speed) || speed === 0) fail('Speed must be a non-zero number');
  const { layer, index, clip } = requireClip(doc, clipId);
  const { nextStart } = clipNeighbours(layer, clip);
  const span = clip.length * Math.abs(clip.speed);
  const length = Math.max(1, Math.min(Math.round(span / Math.abs(speed)), nextStart - clip.start));
  putClip(layer, index, { ...clip, speed, length });
}

/**
 * Split a clip at parent frame `frame` (start < frame < end) into two clips showing exactly what the one
 * showed. The second gets a new id and a copy of the first's tracks / driver entries. Returns it.
 */
export function splitClipOp(doc: PDDocument, clipId: Id, frame: number): Clip {
  const { layer, index, clip } = requireClip(doc, clipId);
  const k = Math.round(frame) - clip.start;
  if (k <= 0 || k >= clip.length) fail('Split inside the clip');
  const s = Math.abs(clip.speed);
  const rev = clipReversed(clip);
  const first: Clip = { ...clip, length: k, srcIn: rev ? clip.srcIn + (clip.length - k) * s : clip.srcIn };
  const second: Clip = { ...clip, id: newId('clp'), start: clip.start + k, length: clip.length - k, srcIn: rev ? clip.srcIn : clip.srcIn + k * s };
  putClip(layer, index, first);
  layer.clips.push(second);
  sortClips(layer);
  copyTargetAnimation(doc, clip.id, second.id, 0);
  return second;
}

/**
 * Duplicate a clip (with its tracks, keys moved along) to `start` (default: right after it): on the same
 * layer if free, else on a new comp layer above it.
 */
export function duplicateClipOp(doc: PDDocument, clipId: Id, start?: number): { layerId: Id; clip: Clip } {
  const { layer, clip } = requireClip(doc, clipId);
  const at = start ?? clipEnd(clip);
  const copy: Clip = { ...JSON.parse(JSON.stringify(clip)), id: newId('clp'), start: at };
  let target: CompLayer = layer;
  if (!clipRangeFree(layer, at, clip.length)) {
    target = createCompLayer(layer.name);
    doc.layers.splice(doc.layers.indexOf(layer) + 1, 0, target);
  }
  target.clips.push(copy);
  sortClips(target);
  copyTargetAnimation(doc, clip.id, copy.id, at - clip.start);
  return { layerId: target.id, clip: copy };
}

/** Delete clips of the open comp with their tracks and driver entries. Unknown ids are ignored. */
export function deleteClipsOp(doc: PDDocument, clipIds: Id[]): void {
  const set = new Set(clipIds);
  for (const layer of doc.layers) {
    if (!isCompLayer(layer)) continue;
    for (let i = layer.clips.length - 1; i >= 0; i--) if (set.has(layer.clips[i].id)) layer.clips.splice(i, 1);
  }
  dropTargetAnimation(doc.tracks, doc.drivers, set);
}

/**
 * Time remap on / off. Turning it on with no `remapTime` track yet makes one with two linear keys (first and
 * last frame of the clip) that reproduce the current mapping, so nothing jumps. Turning it off keeps the
 * track (on again restores it).
 */
export function setClipRemapOp(doc: PDDocument, clipId: Id, on: boolean): void {
  const { layer, index, clip } = requireClip(doc, clipId);
  const first = clipLinearTime(clip, clip.start);
  putClip(layer, index, { ...clip, remap: on, remapTime: clip.remapTime ?? first });
  if (on && !doc.tracks.some((t) => t.target === clip.id && t.path === 'remapTime')) {
    const last = clip.start + Math.max(0, clip.length - 1);
    doc.tracks.push({
      id: newId('tr'), target: clip.id, path: 'remapTime',
      keys: [
        { t: clip.start, v: first, in: 'linear', out: 'linear' },
        { t: last, v: clipLinearTime(clip, last), in: 'linear', out: 'linear' },
      ],
    });
  }
}

// ---------------------------------------------------------------- precompose

export interface PrecomposeOptions {
  name?: string;
  mode?: Clip['mode'];
}

/**
 * Precompose: move layers of the open comp (and everything that belongs only to them) into a new comp and
 * put a clip of it in their place, at the same time and place, so the picture does not change.
 *
 * - The layers (with their drawings / clips) and their strokes move; a stroke also listed by a layer that
 *   stays is copied instead (new id).
 * - Nodes they need (surfaces, groups, their parents, constraint targets: any id reference, followed
 *   through nodes) move when nothing that stays refers to them, else they are copied with new ids (the Home
 *   Plane usually is). Render cameras (first camera, camera cuts) are copied so the new comp renders the
 *   same shot. Forces, fields and other nodes nothing moved refers to stay in the parent, where they keep
 *   acting on the clip's strokes in 'scene' mode.
 * - Tracks and driver entries of moved objects move; those of copied nodes are copied. Bake records of the
 *   moved layers move.
 * - The comp layer goes where the lowest moved layer was; the clip covers the whole parent timeline
 *   (start 0, speed 1, identity placement). The new comp gets the parent's size, length and background.
 * Exact only if the moved layers were next to each other in the stack (layers between them would now
 * draw above or below all of them).
 */
export function precomposeLayersOp(doc: PDDocument, layerIds: Id[], opts: PrecomposeOptions = {}): { comp: Comp; layerId: Id; clip: Clip } {
  ensureComps(doc);
  const pick = new Set(layerIds);
  const moved = doc.layers.filter((l) => pick.has(l.id));
  if (!moved.length) fail('Choose layers to precompose');
  const staying = doc.layers.filter((l) => !pick.has(l.id));
  const at = doc.layers.findIndex((l) => pick.has(l.id));

  // strokes: moved unless a staying layer lists them too (then copied)
  const strokeIdsOf = (ls: Layer[]) => new Set(ls.flatMap((l) => l.drawings.flatMap((d) => d.strokes)));
  const movedStrokeIds = strokeIdsOf(moved);
  const stayingStrokeIds = strokeIdsOf(staying);
  const strokeMap = freshIdMap([...movedStrokeIds].filter((id) => stayingStrokeIds.has(id)));
  const byId = new Map(doc.strokes.map((s) => [s.id, s]));
  const movedStrokes = [...movedStrokeIds].map((id) => byId.get(id)).filter((s): s is Stroke => !!s);

  // nodes: closure of references from the moved content, followed through nodes
  const nodeIds = new Set(doc.nodes.map((n) => n.id));
  const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
  const cameras = new Set<Id>();
  const firstCam = doc.nodes.find((n) => n.type === 'camera');
  if (firstCam) cameras.add(firstCam.id);
  referencedIds(doc.settings.cameraCuts, nodeIds, cameras);
  const needed = referencedIds([moved, movedStrokes], nodeIds);
  for (const c of cameras) needed.add(c);
  for (let grow = true; grow; ) {
    grow = false;
    for (const id of [...needed]) {
      for (const r of referencedIds(nodeById.get(id), nodeIds)) if (!needed.has(r)) needed.add(r), (grow = true);
    }
  }
  // a needed node stays (and is copied) when anything that stays refers to it, or it is a render camera
  const stayingStrokes = doc.strokes.filter((s) => !movedStrokeIds.has(s.id) || stayingStrokeIds.has(s.id));
  const stays = new Set<Id>([...nodeIds].filter((id) => !needed.has(id)));
  for (const c of cameras) stays.add(c);
  referencedIds([staying, stayingStrokes, doc.settings], nodeIds, stays);
  for (let grow = true; grow; ) {
    grow = false;
    for (const id of [...stays]) {
      for (const r of referencedIds(nodeById.get(id), nodeIds)) if (needed.has(r) && !stays.has(r)) stays.add(r), (grow = true);
    }
  }
  const copiedNodes = [...needed].filter((id) => stays.has(id));
  const movedNodes = new Set([...needed].filter((id) => !stays.has(id)));
  const nodeMap = freshIdMap(copiedNodes);
  const map = new Map<Id, Id>([...strokeMap, ...nodeMap]);

  // build the new comp's content (new objects; the originals are left untouched for undo)
  const newNodes: SceneNode[] = doc.nodes.filter((n) => needed.has(n.id)).map((n) => remapIds(n, map));
  const newLayers = moved.map((l) => remapIds(l, map));
  const newStrokes = movedStrokes.map((s) => remapIds(s, map));
  const movedTargets = new Set<Id>([...movedStrokeIds].filter((id) => !strokeMap.has(id)));
  for (const id of movedNodes) movedTargets.add(id);
  for (const l of moved) {
    movedTargets.add(l.id);
    for (const c of layerClips(l)) movedTargets.add(c.id);
  }
  const animTargets = new Set<Id>([...movedTargets, ...map.keys()]);
  const newTracks: Track[] = [];
  const keepTracks: Track[] = [];
  for (const tr of doc.tracks) {
    if (animTargets.has(tr.target)) {
      const c = remapIds(tr, map);
      if (map.has(tr.target)) c.id = newId('tr');
      newTracks.push(c);
      if (!movedTargets.has(tr.target)) keepTracks.push(tr);
    } else keepTracks.push(tr);
  }
  const newDrivers: DriverEntry[] = [];
  const keepDrivers: DriverEntry[] = [];
  for (const d of doc.drivers ?? []) {
    if (animTargets.has(d.target)) {
      const c = remapIds(d, map);
      if (map.has(d.target)) c.id = newId('dr');
      newDrivers.push(c);
      if (!movedTargets.has(d.target)) keepDrivers.push(d);
    } else keepDrivers.push(d);
  }
  const bakes = Array.isArray(doc.bakes) ? (doc.bakes as { layer?: Id }[]) : [];
  const newBakes = bakes.filter((b) => b.layer && pick.has(b.layer));

  const s = doc.settings;
  const settings: Partial<Settings> = { frames: s.frames, width: s.width, height: s.height, background: [...s.background] as Settings['background'] };
  if (s.startNumber !== undefined) settings.startNumber = s.startNumber;
  if (s.cameraCuts !== undefined) settings.cameraCuts = remapIds(s.cameraCuts, map);
  const comp: Comp = {
    id: newId('cmp'),
    name: opts.name ?? uniqueCompName(doc, moved.length === 1 ? `${moved[0].name} comp` : 'Precomp'),
    settings,
    nodes: newNodes,
    layers: newLayers,
    strokes: newStrokes,
    tracks: newTracks,
    drivers: newDrivers,
    fields: [],
  };
  if (newBakes.length) comp.bakes = newBakes.map((b) => remapIds(b, map));

  // the parent: layers out, comp layer in, moved objects out (arrays changed in place)
  const layer = createCompLayer(comp.name);
  const clip = createClip(comp.id, 0, Math.max(1, s.frames), { mode: opts.mode ?? 'scene' });
  layer.clips.push(clip);
  const keepLayers = staying.slice();
  keepLayers.splice(Math.min(at, keepLayers.length), 0, layer);
  doc.layers.splice(0, doc.layers.length, ...keepLayers);
  const keepStrokes = doc.strokes.filter((x) => !movedTargets.has(x.id));
  doc.strokes.splice(0, doc.strokes.length, ...keepStrokes);
  const keepNodes = doc.nodes.filter((n) => !movedNodes.has(n.id));
  doc.nodes.splice(0, doc.nodes.length, ...keepNodes);
  doc.tracks.splice(0, doc.tracks.length, ...keepTracks);
  if (doc.drivers) doc.drivers.splice(0, doc.drivers.length, ...keepDrivers);
  if (newBakes.length) bakes.splice(0, bakes.length, ...bakes.filter((b) => !newBakes.includes(b)));
  doc.comps!.push(comp);
  return { comp, layerId: layer.id, clip };
}
