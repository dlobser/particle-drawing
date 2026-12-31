/**
 * Comps (precomps): several timelines in one project. Pure data helpers, no DOM, no GPU.
 *
 * Storage (DECISIONS "Comps"): the comp open in the editor is the document's top level (`doc.layers`,
 * `doc.nodes`, `doc.settings.frames` ... exactly as before comps existed), so every existing reader keeps
 * working on "the comp being worked on". Every comp, open or not, has an entry in `doc.comps` (user order);
 * a closed comp keeps its content in its entry under COMP_CONTENT_KEYS plus `settings` (COMP_SETTINGS_KEYS
 * only). Looks, curves, assets, buffers, exposed pins and the other settings are shared by all comps.
 *
 * - `compView(doc, id)` is a read-only document-shaped object for any comp (the shared pools are the
 *   same arrays), so evaluateScene and exporters work on a comp that is not open. Never mutate a view.
 * - `openCompIn(doc, id)` swaps the content in place (wrap it in `switchComp` for undo, core/comps/commands.ts).
 * Ids are unique across the whole project: a stroke id names one stroke in one comp.
 */
import { newId } from '../ids';
import { markStructureChanged } from '../lookup';
import type { Clip, Comp, CompLayer, Id, Layer, PDDocument, Settings } from '../types';
import { identityTransform } from '../types';

/** Top-level document keys that belong to a comp (the rest is shared by every comp). */
export const COMP_CONTENT_KEYS = ['nodes', 'layers', 'strokes', 'tracks', 'drivers', 'fields', 'bakes', 'animateOn', 'selectionSets', 'isolation', 'solo'] as const;
export type CompContentKey = (typeof COMP_CONTENT_KEYS)[number];
/** Content keys that are always arrays (missing = []). */
export const COMP_ARRAY_KEYS = ['nodes', 'layers', 'strokes', 'tracks', 'drivers', 'fields'] as const;

/**
 * Settings that belong to a comp's timeline. Everything else in `settings` (fps, seed, default Look,
 * render / accumulation / depth settings, project name ...) is shared. fps is shared on purpose (clip
 * time maps frames to frames; see DECISIONS).
 */
export const COMP_SETTINGS_KEYS = ['frames', 'width', 'height', 'background', 'startNumber', 'rangeIn', 'rangeOut', 'markers', 'audio', 'cameraCuts', 'reference'] as const;

// ---------------------------------------------------------------- comp layers and clips

export function isCompLayer(layer: Layer | undefined | null): layer is CompLayer {
  return !!layer && layer.kind === 'comp';
}

/** Clips of a layer ([] for drawing layers). */
export function layerClips(layer: Layer): Clip[] {
  return isCompLayer(layer) && Array.isArray(layer.clips) ? layer.clips : [];
}

export function createCompLayer(name = 'Comp layer'): CompLayer {
  return { id: newId('L'), name, visible: true, opacity: 1, kind: 'comp', drawings: [], clips: [] };
}

/** A clip with every field at its default (speed 1, no loop, identity placement, scene mode). */
export function createClip(comp: Id, start: number, length: number, fields: Partial<Clip> = {}): Clip {
  return {
    id: newId('clp'),
    comp,
    start,
    length: Math.max(1, length),
    srcIn: 0,
    speed: 1,
    loop: 'none',
    transform: identityTransform(),
    anchor: [0, 0, 0],
    opacity: 1,
    mode: 'scene',
    ...fields,
  };
}

export const clipEnd = (c: Clip) => c.start + c.length;

/** Keep a comp layer's clips sorted by start (they never overlap). */
export function sortClips(layer: CompLayer): void {
  layer.clips.sort((a, b) => a.start - b.start);
}

/** Is [start, start + length) free on a comp layer (ignoring the clip `except`)? */
export function clipRangeFree(layer: Layer, start: number, length: number, except?: Id): boolean {
  return !layerClips(layer).some((c) => c.id !== except && start < clipEnd(c) && c.start < start + length);
}

// ---------------------------------------------------------------- comps header

/** Root document of a view (the document itself when it is not a view). */
const views = new WeakMap<PDDocument, { root: PDDocument; comp: Id }>();
export function rootDocument(doc: PDDocument): PDDocument {
  return views.get(doc)?.root ?? doc;
}
/** Comp whose content is at the top level of `doc` (a view's comp, else the open comp). */
export function viewedCompId(doc: PDDocument): Id | undefined {
  return views.get(doc)?.comp ?? doc.openComp;
}
export const isCompView = (doc: PDDocument) => views.has(doc);

/**
 * Give a document its comps header if it has none (in-memory documents made before comps, tests):
 * one comp named `name`, open and main. Idempotent. Returns the open comp's id.
 */
export function ensureComps(doc: PDDocument, name = 'Main'): Id {
  const root = rootDocument(doc);
  if (!Array.isArray(root.comps)) root.comps = [];
  if (!root.openComp || !root.comps.some((c) => c.id === root.openComp)) {
    const id = root.openComp ?? newId('cmp');
    if (!root.comps.some((c) => c.id === id)) root.comps.unshift({ id, name });
    root.openComp = id;
  }
  if (!root.mainComp || !root.comps.some((c) => c.id === root.mainComp)) root.mainComp = root.comps[0].id;
  return root.openComp;
}

export function findComp(doc: PDDocument, id: Id): Comp | undefined {
  return rootDocument(doc).comps?.find((c) => c.id === id);
}

export const isOpenComp = (doc: PDDocument, id: Id) => rootDocument(doc).openComp === id;

/** Pick the timeline keys of a settings object. */
function timelineSettings(settings: Record<string, unknown>): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const k of COMP_SETTINGS_KEYS) if (settings[k] !== undefined) out[k] = settings[k];
  return out as Partial<Settings>;
}

/**
 * Settings as a comp sees them: the shared settings with that comp's timeline keys (a new object for a
 * closed comp; `doc.settings` itself for the open one).
 */
export function compSettings(doc: PDDocument, id: Id): Settings {
  const root = rootDocument(doc);
  if (root.openComp === id || !root.comps?.length) return root.settings;
  const comp = findComp(root, id);
  const out: Record<string, unknown> = { ...root.settings };
  for (const k of COMP_SETTINGS_KEYS) delete out[k];
  Object.assign(out, comp?.settings ?? {});
  return out as Settings;
}

/** Frames of a comp's timeline (>= 1). */
export function compFrames(doc: PDDocument, id: Id): number {
  return Math.max(1, Number(compSettings(doc, id).frames) || 1);
}

/** A comp's layers (the top-level layers for the open comp). */
export function compLayers(doc: PDDocument, id: Id): Layer[] {
  const root = rootDocument(doc);
  if (root.openComp === id || !root.comps?.length) return root.layers;
  return findComp(root, id)?.layers ?? [];
}

/**
 * A document-shaped, read-only object for comp `id`: its content and timeline settings with the shared
 * pools (looks, curves, assets, the other settings) of the project. The open comp's view is the document
 * itself (no behaviour change). A closed comp gets a new object each call (cheap: references, plus a
 * settings copy); `rootDocument(view)` gives the project back. Undefined for an unknown id.
 */
export function compView(doc: PDDocument, id: Id): PDDocument | undefined {
  const root = rootDocument(doc);
  if (root.openComp === id) return root;
  const comp = findComp(root, id);
  if (!comp) return undefined;
  const view: PDDocument = { ...root };
  const v = view as Record<string, unknown>;
  for (const k of COMP_CONTENT_KEYS) delete v[k];
  for (const k of COMP_CONTENT_KEYS) if (comp[k] !== undefined) v[k] = comp[k];
  for (const k of COMP_ARRAY_KEYS) if (!Array.isArray(view[k])) (view as Record<string, unknown>)[k] = [];
  view.settings = compSettings(root, id);
  views.set(view, { root, comp: id });
  return view;
}

/**
 * Make comp `id` the open one, in place: the open comp's content goes into its entry, `id`'s content
 * comes to the top level. Array and object references move, nothing is copied, so `openCompIn(doc, prev)`
 * is the exact inverse. `doc.settings` stays the same object (its timeline keys are swapped).
 * Returns the previously open comp id. Not undoable by itself: use the `switchComp` command.
 */
export function openCompIn(doc: PDDocument, id: Id): Id {
  if (isCompView(doc)) throw new Error('openCompIn: a comp view is read-only');
  const prev = ensureComps(doc);
  if (prev === id) return prev;
  const target = findComp(doc, id);
  if (!target) throw new Error(`openCompIn: no comp ${id}`);
  const cur = findComp(doc, prev)!;
  const settings = doc.settings as Record<string, unknown>;
  const top = doc as Record<string, unknown>;
  const entry = cur as Record<string, unknown>, next = target as Record<string, unknown>;
  // pack the open comp
  for (const k of COMP_CONTENT_KEYS) {
    if (top[k] !== undefined) entry[k] = top[k];
    else delete entry[k];
    delete top[k];
  }
  cur.settings = timelineSettings(settings);
  for (const k of COMP_SETTINGS_KEYS) delete settings[k];
  // unpack the target
  for (const k of COMP_CONTENT_KEYS) {
    if (next[k] !== undefined) top[k] = next[k];
    delete next[k];
  }
  for (const k of COMP_ARRAY_KEYS) if (!Array.isArray(doc[k])) (doc as Record<string, unknown>)[k] = [];
  Object.assign(settings, target.settings ?? {});
  delete target.settings;
  doc.openComp = id;
  markStructureChanged(doc);
  return prev;
}

/** Ids of every comp, in user order. */
export function compIds(doc: PDDocument): Id[] {
  return (rootDocument(doc).comps ?? []).map((c) => c.id);
}
