/**
 * Glue between library presets and the editor: capture the current brush (Brush, pen prefs, wet / push, the
 * Look for new strokes, optionally colour / live symmetry / brush-bound forces) as a preset, and apply a preset
 * (brush settings + its Look copied into the project, deduplicated, in one undo step).
 */
import { addItem, clone, CompositeCommand, createBrush, mutate, newId, removeItems, type Brush, type Command, type Id, type Look, type RGBA, type SceneNode } from '../../core';
import { buildPreset, canonicalJson, hashText, lookContentHash, presetContentHash, type BrushPreset, type IncludeOptions, type PresetInput } from '../../io/brushlib/format';
import { outdatedLooks, planLook, projectLookHash } from '../../io/brushlib/project';
import { useDrawing } from '../drawing/drawingState';
import { brushForces } from '../forces/commands';
import { useSmear } from '../smear/state';
import { useEditor } from '../state/editorStore';
import { activeLook, docStore, requestRender } from '../state/session';
import { useSymmetryUi } from '../symmetry/state';

export interface SaveOptions {
  name: string;
  include: IncludeOptions;
  tags?: string[];
  folder?: string;
}

const penNow = () => {
  const d = useDrawing.getState();
  return { stabiliser: d.stabiliser, stringLength: d.stringLength, pressureSmoothing: d.pressureSmoothing };
};
const wetNow = () => {
  const s = useSmear.getState();
  return { wet: s.wet, push: s.push, wetRadius: s.wetRadius ?? 0 };
};

/** Preset input for the current editor state (Look = the Look for new strokes, or `look`). */
export function captureInput(o: SaveOptions, look: Look | undefined = activeLook(), color?: RGBA): PresetInput {
  const brush = useEditor.getState().brush;
  const doc = docStore.doc;
  return {
    name: o.name,
    brush: { ...brush, color: color ?? brush.color } as unknown as Record<string, unknown>,
    pen: penNow(),
    wet: wetNow(),
    look: look ?? null,
    curves: doc.curves,
    assets: doc.assets,
    include: o.include,
    symmetry: useSymmetryUi.getState().stack,
    forces: brushForces().map((n) => clone(n) as unknown as Record<string, unknown>),
    tags: o.tags,
    folder: o.folder,
  };
}

export const captureCurrent = (o: SaveOptions): BrushPreset => buildPreset(captureInput(o));

/** A preset from a stroke: its Look and colour + the current brush settings. */
export function captureFromStroke(strokeId: Id, o: SaveOptions): BrushPreset | null {
  const doc = docStore.doc;
  const s = doc.strokes.find((x) => x.id === strokeId);
  if (!s) return null;
  const look = doc.looks.find((l) => l.id === s.look) ?? activeLook();
  return buildPreset(captureInput(o, look, s.color as RGBA));
}

const brushDefaults = (): Record<string, unknown> => {
  const { id: _i, name: _n, color: _c, ...rest } = createBrush();
  return rest;
};

/** Preset data with defaults for missing fields (old presets), for comparisons. */
const normalisedData = (p: BrushPreset) => ({ ...brushDefaults(), ...p.data });

/** Hash of "what the current brush would save as" against a preset's include options. */
export function currentHash(p: BrushPreset): string {
  const cur = captureInput({ name: p.name, include: p.include });
  const tmp = buildPreset(cur);
  tmp.data = { ...brushDefaults(), ...tmp.data };
  if (!p.look) tmp.look = null;
  if (!p.pen) delete tmp.pen;
  if (!p.wet) delete tmp.wet;
  return presetContentHash(tmp);
}

export function presetHash(p: BrushPreset): string {
  return presetContentHash({ ...p, data: normalisedData(p) });
}

/** True when the current brush differs from preset `p` (the modified dot). */
export const isModified = (p: BrushPreset) => currentHash(p) !== presetHash(p);

/** Hash of a brush-bound force as a preset carries it (ids, names and the preset marker ignored). */
const forceHash = (n: Record<string, unknown>) => {
  const { id: _i, name: _n, libraryPreset: _l, brushPreset: _b, ...rest } = n;
  return hashText(canonicalJson(rest));
};

export interface ApplyResult {
  lookId: Id | null;
  /** A project Look made from an older version of this preset (offer "Update Look in this project"). */
  outdated?: Id;
}

/**
 * Make `p` the active brush and its Look the Look for new strokes. Document changes (Look, curves, images,
 * bound forces) are one undo step; brush settings are editor preferences (autosaved as before).
 */
export function applyPreset(p: BrushPreset): ApplyResult {
  const ed = useEditor.getState();
  const cur = ed.brush;
  const next: Brush = { ...createBrush(), ...(p.data as Partial<Brush>), id: cur.id, name: p.name, color: p.include.color && p.color ? ([...p.color] as RGBA) : cur.color };
  ed.setBrush(next);
  if (p.pen) useDrawing.getState().set({ ...p.pen });
  if (p.wet) useSmear.getState().set({ wetRadius: 0, ...p.wet });
  if (p.include.symmetry && p.symmetry?.stack?.length) useSymmetryUi.getState().set({ live: true, stack: clone(p.symmetry.stack) as never });

  const doc = docStore.doc;
  const kids: Command[] = [];
  let lookId: Id | null = null;
  let outdated: Id | undefined;
  const plan = planLook(doc, p);
  if (plan?.kind === 'existing') lookId = plan.lookId;
  else if (plan?.kind === 'add') {
    for (const c of plan.curves) kids.push(addItem('curves', c));
    for (const a of plan.assets) kids.push(addItem('assets', a));
    kids.push(addItem('looks', plan.look));
    lookId = plan.look.id;
    outdated = plan.outdated;
  }
  if (p.include.forces && p.forces?.length) {
    const have = new Set(brushForces().map((n) => forceHash(n as Record<string, unknown>)));
    for (const f of p.forces) {
      if (have.has(forceHash(f))) continue;
      const n = clone(f) as unknown as SceneNode;
      n.id = newId('n');
      n.parent = null;
      n.libraryPreset = p.id;
      kids.push(addItem('nodes', n));
    }
  }
  if (kids.length) docStore.execute(new CompositeCommand(`Use brush "${p.name}"`, kids));
  if (lookId) useEditor.setState({ activeLookId: lookId });
  requestRender();
  return { lookId, outdated };
}

/**
 * "Update Look in this project": the older project Look takes the library version's content (keeps its id and
 * name, so every stroke using it updates), the separate copy added by `applyPreset` is removed. One undo step.
 */
export function updateProjectLook(oldId: Id, newId_: Id): boolean {
  const doc = docStore.doc;
  const old = doc.looks.find((l) => l.id === oldId);
  const fresh = doc.looks.find((l) => l.id === newId_);
  if (!old || !fresh) return false;
  const before = clone(old);
  const after = { ...clone(fresh), id: old.id, name: old.name };
  const swap = (d: typeof doc, v: Look) => {
    const i = d.looks.findIndex((l) => l.id === oldId);
    if (i >= 0) d.looks[i] = clone(v);
  };
  const strokes = doc.strokes.filter((s) => s.look === newId_);
  docStore.execute(
    new CompositeCommand(`Update Look "${old.name}" from the library`, [
      mutate('Update Look', { ids: [oldId] }, (d) => swap(d, after), (d) => swap(d, before)),
      mutate('Reassign strokes', { ids: strokes.map((s) => s.id) }, () => strokes.forEach((s) => (s.look = oldId)), () => strokes.forEach((s) => (s.look = newId_))),
      removeItems([newId_], 'Remove duplicate Look'),
    ]),
  );
  if (useEditor.getState().activeLookId === newId_) useEditor.setState({ activeLookId: oldId });
  requestRender();
  return true;
}

export { outdatedLooks, projectLookHash, lookContentHash };
