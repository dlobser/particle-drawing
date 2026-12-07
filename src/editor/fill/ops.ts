/**
 * Fill operations (one undo step each): fill the selection, add strokes to a fill as holes / contours,
 * remove strokes from fills, remove fills, bucket fill at a canvas point. Fills are strokes with
 * kind 'fill' (core/fill.ts); a new fill goes into its boundaries' drawing directly before the first
 * boundary, so the stored order matches the drawn order. New fills use the ink colour and the fill
 * Look from `useFillPrefs` (created on first use: "Fill", one solid fill style).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { addItem, mutate, newId, newSeed, removeItems, setProperty, type Id, type Look, type PDDocument, type Stroke } from '../../core';
import { createFillStroke, fillsUsing, isFill, lookHasFillStyle, type FillOrder, type FillStroke } from '../../core/fill';
import { strokeHome } from '../edit/clipboard';
import { inkColor } from '../drawing/colorOps';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine, requestRender } from '../state/session';
import { enclosedHoles, innermostContaining, type Outline } from './bucket';

export interface FillPrefs {
  /** Look for new fills ('' = the first Look with a fill style, created when missing). */
  look: Id;
  /** Bucket: leave strokes enclosed by the filled outline empty (they become holes). */
  bucketHoles: boolean;
  /** Where new fills draw. */
  order: FillOrder;
  /** Every new brush stroke gets its own fill (editor/fill/brushFill.ts). */
  fillNewStrokes: boolean;
  set(p: Partial<Omit<FillPrefs, 'set'>>): void;
}

export const useFillPrefs = create<FillPrefs>()(
  persist((set) => ({ look: '', bucketHoles: true, order: 'below' as FillOrder, fillNewStrokes: false, set: (p) => set(p) }), {
    name: 'pd.fill.v1',
    partialize: (s) => ({ look: s.look, bucketHoles: s.bucketHoles, order: s.order, fillNewStrokes: s.fillNewStrokes }),
  }),
);

const doc = () => docStore.doc;
const say = (message: string) => useEditor.setState({ message });
const byId = (d: PDDocument, id: Id) => d.strokes.find((s) => s.id === id);

/** Looks that have a fill style. */
export function fillLooks(d: PDDocument = doc()): Look[] {
  return d.looks.filter((l) => lookHasFillStyle(l));
}

export function newFillLook(name = 'Fill', mode: 'solid' | 'texture' | 'particles' = 'solid'): Look {
  return { id: newId('look'), name, styles: [{ type: 'fill', mode }] };
}

/** The Look new fills get: the preference, else the first fill Look, else a new one (added inside the caller's gesture). */
function fillLookForNew(): Id {
  const d = doc();
  const pref = useFillPrefs.getState().look;
  if (pref && d.looks.some((l) => l.id === pref)) return pref;
  const existing = fillLooks(d)[0];
  if (existing) return existing.id;
  const look = newFillLook();
  docStore.execute(addItem('looks', look, undefined, 'New fill Look'));
  return look.id;
}

/** Add a fill over boundary strokes of one drawing; returns its id. Must run inside a gesture. */
function addFill(boundaries: Stroke[], name?: string): Id | null {
  const d = doc();
  const homes = boundaries.map((b) => ({ b, h: strokeHome(d, b.id) })).filter((x) => x.h);
  if (!homes.length) return null;
  const home = homes[0].h!;
  const same = homes.filter((x) => x.h!.layerId === home.layerId && x.h!.drawingId === home.drawingId).sort((a, b) => a.h!.index - b.h!.index);
  const look = fillLookForNew();
  const n = d.strokes.filter(isFill).length + 1;
  const fill = createFillStroke({
    id: newId('k'), boundaries: same.map((x) => x.b), look, color: inkColor(), seed: newSeed(), name: name ?? `Fill ${n}`,
    order: useFillPrefs.getState().order,
  });
  const layerId = home.layerId, drawingId = same[0].h!.drawingId;
  const drawingOf = (dd: PDDocument) => dd.layers.find((l) => l.id === layerId)?.drawings.find((x) => x.id === drawingId);
  docStore.execute(
    mutate('Add fill', { ids: [fill.id, layerId], structural: true },
      (dd) => {
        dd.strokes.push(fill);
        const dr = drawingOf(dd);
        if (!dr) return;
        const at = dr.strokes.indexOf(same[0].b.id);
        dr.strokes.splice(at >= 0 ? at : dr.strokes.length, 0, fill.id);
      },
      (dd) => {
        const i = dd.strokes.findIndex((s) => s.id === fill.id);
        if (i >= 0) dd.strokes.splice(i, 1);
        const dr = drawingOf(dd);
        const j = dr ? dr.strokes.indexOf(fill.id) : -1;
        if (dr && j >= 0) dr.strokes.splice(j, 1);
      }),
  );
  if (same.length < boundaries.length) say(`Fill: ${boundaries.length - same.length} stroke(s) on another drawing were left out`);
  return fill.id;
}

function selected(): Stroke[] {
  const sel = new Set(useEditor.getState().selection);
  return doc().strokes.filter((s) => sel.has(s.id));
}

const outlinesOf = (list: Stroke[]) => list.filter((s) => !isFill(s));

/** One fill over some strokes as one undo step; selects it unless `select` is false. */
export function fillStrokes(strokes: Stroke[], label: string, select = true): Id | null {
  docStore.beginGesture(label);
  let id: Id | null = null;
  try {
    id = addFill(outlinesOf(strokes));
  } finally {
    docStore.endGesture();
  }
  if (id && select) useEditor.getState().setSelection([id]);
  if (id) requestRender();
  return id;
}

/** Fill selection: one fill from all selected strokes (even-odd: inner outlines become holes). */
export function fillSelection(): Id | null {
  const strokes = outlinesOf(selected());
  if (!strokes.length) {
    say('Fill selection: select one or more strokes first');
    return null;
  }
  docStore.beginGesture('Fill selection');
  let id: Id | null = null;
  try {
    id = addFill(strokes);
  } finally {
    docStore.endGesture();
  }
  if (id) {
    useEditor.getState().setSelection([id]);
    requestRender();
  }
  return id;
}

/** The fill an operation on the selection targets: a selected fill, else the one fill using a selected stroke. */
export function targetFill(sel: Stroke[] = selected()): FillStroke | null {
  const fills = sel.filter(isFill);
  if (fills.length === 1) return fills[0];
  if (fills.length > 1) return null;
  const using = new Set<FillStroke>();
  for (const s of sel) for (const f of fillsUsing(doc(), s.id)) using.add(f);
  return using.size === 1 ? [...using][0] : null;
}

const setBoundaries = (f: FillStroke, boundaries: Id[], label: string) =>
  docStore.execute(setProperty(f.id, 'fill', { ...f.fill, boundaries }, label));

/** Add the selected strokes to a fill (holes inside it, islands inside holes, or more outer contours). */
export function addSelectionToFill(): boolean {
  const sel = selected();
  const fill = targetFill(sel);
  if (!fill) {
    say('Add to fill: select one fill (or one of its outlines) and the strokes to add');
    return false;
  }
  const add = outlinesOf(sel).map((s) => s.id).filter((id) => !fill.fill.boundaries.includes(id));
  if (!add.length) {
    say('Add to fill: nothing new to add');
    return false;
  }
  setBoundaries(fill, [...fill.fill.boundaries, ...add], add.length > 1 ? `Add ${add.length} holes to fill` : 'Add hole to fill');
  useEditor.getState().setSelection([fill.id]);
  requestRender();
  return true;
}

/** Remove the selected strokes from the selected fill, or from every fill that uses them. */
export function removeSelectionFromFill(): number {
  const sel = selected();
  const strokes = outlinesOf(sel).map((s) => s.id);
  const fills = sel.filter(isFill);
  const targets = fills.length ? fills : [...new Set(strokes.flatMap((id) => fillsUsing(doc(), id)))];
  let n = 0;
  docStore.beginGesture('Remove from fill');
  try {
    for (const f of targets) {
      const keep = f.fill.boundaries.filter((id) => !strokes.includes(id));
      if (keep.length === f.fill.boundaries.length) continue;
      setBoundaries(f, keep, 'Remove from fill');
      n++;
    }
  } finally {
    docStore.endGesture();
  }
  if (!n) say('Remove from fill: select a fill outline (and its fill to pick one fill)');
  requestRender();
  return n;
}

/** Remove the selected fills, or the fills of the selected strokes (the strokes stay). */
export function removeFills(): number {
  const sel = selected();
  let ids = sel.filter(isFill).map((f) => f.id);
  if (!ids.length) ids = [...new Set(sel.flatMap((s) => fillsUsing(doc(), s.id).map((f) => f.id)))];
  if (!ids.length) {
    say('Remove fill: select a fill or one of its outlines');
    return 0;
  }
  docStore.execute(removeItems(ids, ids.length > 1 ? `Remove ${ids.length} fills` : 'Remove fill'));
  useEditor.getState().setSelection(useEditor.getState().selection.filter((id) => !ids.includes(id)));
  requestRender();
  return ids.length;
}

/** Ids to delete with a selection: fills whose every boundary is being deleted go too. */
export function withOrphanedFills(d: PDDocument, ids: Id[]): Id[] {
  const set = new Set(ids);
  const extra = d.strokes.filter((s): s is FillStroke => isFill(s) && !set.has(s.id) && s.fill.boundaries.length > 0 && s.fill.boundaries.every((b) => set.has(b) || !byId(d, b)));
  return extra.length ? [...ids, ...extra.map((f) => f.id)] : ids;
}

/** Canvas outlines of the visible, non-fill strokes of the last frame. */
function canvasOutlines(): Outline[] {
  const e = getEngine();
  const lf = e?.lastFrame;
  if (!e || !lf) return [];
  const out: Outline[] = [];
  const seen = new Set<Id>();
  for (const es of lf.scene.strokes) {
    if (isFill(es.stroke) || seen.has(es.stroke.id) || es.stroke.locked === true) continue;
    if (!byId(doc(), es.stroke.id)) continue; // computed strokes (echo copies, in-betweens)
    seen.add(es.stroke.id);
    const pts = e.strokeOutline(es.stroke.id);
    if (pts && pts.length >= 9) out.push({ id: es.stroke.id, pts });
  }
  return out;
}

/**
 * Bucket at a canvas point: clicking an existing fill selects it (Shift: also gives it the current colour
 * and fill Look); otherwise the innermost stroke around the point is filled, with the strokes it encloses
 * left empty as holes when `bucketHoles` is on.
 */
export function bucketAt(x: number, y: number, mods: { shift?: boolean } = {}): Id | null {
  const e = getEngine();
  if (!e) return null;
  const hit = e.pickStroke(x, y, 0);
  const hitStroke = hit ? byId(doc(), hit) : undefined;
  if (isFill(hitStroke)) {
    if (mods.shift) {
      docStore.beginGesture('Recolour fill');
      try {
        docStore.execute(setProperty(hitStroke.id, 'color', [...inkColor()], 'Recolour fill'));
        const look = fillLookForNew();
        if (hitStroke.look !== look) docStore.execute(setProperty(hitStroke.id, 'look', look, 'Recolour fill'));
      } finally {
        docStore.endGesture();
      }
    }
    useEditor.getState().setSelection([hitStroke.id]);
    requestRender();
    return hitStroke.id;
  }
  const outlines = canvasOutlines();
  const boundary = innermostContaining(outlines, x, y);
  if (!boundary) {
    say('Fill: click inside a closed stroke (open strokes close with a straight line)');
    return null;
  }
  const holes = useFillPrefs.getState().bucketHoles ? enclosedHoles(outlines, boundary, x, y) : [];
  const strokes = [boundary, ...holes].map((o) => byId(doc(), o.id)).filter((s): s is Stroke => !!s);
  docStore.beginGesture('Bucket fill');
  let id: Id | null = null;
  try {
    id = addFill(strokes);
  } finally {
    docStore.endGesture();
  }
  if (id) {
    useEditor.getState().setSelection([id]);
    say(holes.length ? `Filled with ${holes.length} hole${holes.length === 1 ? '' : 's'}` : 'Filled');
    requestRender();
  }
  return id;
}
