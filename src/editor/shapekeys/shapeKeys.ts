/**
 * Shape keys in the editor (core maths: core/tween/shapeKeys.ts; storage: a `shape` track per stroke).
 *
 *  - `viewStroke(s)`: the stroke as the Edit tool shows and edits it at the current frame (the keyed
 *    shape, or its pending edit). Strokes without shape keys are returned as they are.
 *  - `commitStrokeEdits(next, label)`: the Edit tool's single write path (replaces `replaceStrokes`).
 *    For a stroke with shape keys an edit on a key's frame edits that key; between keys it keys the
 *    edited shape with Auto key on, else it becomes a pending (changed, not keyed) shape for this frame,
 *    shown at once and dropped when the frame changes - the same convention as any keyable property
 *    (keys/keying.ts). Strokes without shape keys are replaced as before.
 *  - `keyShapeSelected()`: Key shape (Alt+S): store the shown shape of each selected stroke at the frame.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  CompositeCommand, findById, markStructureChanged, newId, replaceObject, type Command, type Id, type PDDocument, type Stroke, type Track,
} from '../../core';
import { clone } from '../../core/path';
import {
  applyShapeKeys, isShapeTrack, setShapeKeyType, shapeKeysOf, shapeKeyType, shapeOfStroke, shapeTrackFor, shapeTrackLive,
  SHAPE_PATH, type ShapeData, type ShapeKeyframe,
} from '../../core/tween/shapeKeys';
import type { TweenKeyType } from '../../curves/tweenTiming';
import { useEditState } from '../edit/editState';
import { pendingKey, useKeys } from '../keys/keyStore';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { nextKeyType } from '../tween/model';

export interface ShapeKeyPrefs {
  /** Shape keys include the per-line channel curves, base colour and dot width (default on). */
  includeChannels: boolean;
  /** Key shape at point level with some points selected: a partial key pinning only those points. */
  selectedOnly: boolean;
  set(p: Partial<Omit<ShapeKeyPrefs, 'set'>>): void;
}

export const useShapeKeyPrefs = create<ShapeKeyPrefs>()(
  persist((set) => ({ includeChannels: true, selectedOnly: false, set: (p) => set(p) }), {
    name: 'pd.shapeKeys.v1',
    partialize: (s) => ({ includeChannels: s.includeChannels, selectedOnly: s.selectedOnly }),
  }),
);

const EPS = 1e-3;
const frameNow = () => useEditor.getState().frame;
const strokeOf = (id: Id) => findById<Stroke>(docStore.doc, id);

/** The shape track that applies to a stroke (keys present, not muted / silenced by solo). */
export function activeShapeTrack(id: Id, doc: PDDocument = docStore.doc): Track | undefined {
  const t = shapeTrackFor(doc, id);
  return t && shapeKeysOf(t).length && shapeTrackLive(doc, t) ? t : undefined;
}

export const hasShapeKeys = (id: Id) => !!activeShapeTrack(id);

export function pendingShape(id: Id): ShapeData | undefined {
  const v = useKeys.getState().pending.get(pendingKey(id, SHAPE_PATH));
  return v && typeof v === 'object' ? (v as ShapeData) : undefined;
}

/** The stroke as shown at `frame` (default: the current frame, pending edit included). */
export function viewStroke(s: Stroke, frame = frameNow()): Stroke {
  const tr = activeShapeTrack(s.id);
  if (!tr) return s;
  const out = applyShapeKeys(s, tr, frame, frame === frameNow() ? pendingShape(s.id) : undefined);
  delete out.__bakeKey;
  delete out.__shapeRange;
  return out;
}

export function viewStrokeOf(id: Id): Stroke | undefined {
  const s = strokeOf(id);
  return s ? viewStroke(s) : undefined;
}

/** Shape key at a frame. */
export function shapeKeyAt(id: Id, frame = frameNow()): ShapeKeyframe | undefined {
  return shapeKeysOf(shapeTrackFor(docStore.doc, id)).find((k) => Math.abs(k.t - frame) < EPS);
}

// ---------------------------------------------------------------------------- commands

/**
 * Edit one stroke's shape track (undo restores it exactly; a track it creates is removed again).
 * `fn` gets a copy of the track (undefined when there is none) and returns the new track or null.
 */
export class ShapeTrackCommand implements Command {
  private before: Track | null = null;
  private after: Track | null = null;
  private done = false;
  constructor(readonly label: string, private strokeId: Id, private fn: (t: Track | undefined) => Track | null) {}
  private write(doc: PDDocument, t: Track | null) {
    const i = doc.tracks.findIndex((x) => x.target === this.strokeId && isShapeTrack(x));
    if (t) {
      if (i >= 0) doc.tracks[i] = clone(t);
      else doc.tracks.push(clone(t));
    } else if (i >= 0) doc.tracks.splice(i, 1);
    markStructureChanged(doc);
  }
  do(doc: PDDocument) {
    if (!this.done) {
      const cur = doc.tracks.find((x) => x.target === this.strokeId && isShapeTrack(x));
      this.before = cur ? clone(cur) : null;
      const next = this.fn(cur ? clone(cur) : undefined);
      if (next) next.keys.sort((a, b) => a.t - b.t);
      this.after = next && next.keys.length ? next : null;
      this.done = true;
    }
    this.write(doc, this.after);
  }
  undo(doc: PDDocument) {
    this.write(doc, this.before);
  }
  touched() {
    return { ids: [this.strokeId, ...(this.before ? [this.before.id] : []), ...(this.after ? [this.after.id] : [])], structural: true };
  }
}

/** Set (value) or clear (undefined) a stroke's pending shape; undo restores the pending state before it. */
export class PendingShapeCommand implements Command {
  readonly label: string;
  private before: Map<string, unknown> | null = null;
  private after: Map<string, unknown> | null = null;
  constructor(private strokeId: Id, private value: ShapeData | undefined, private frame: number, label = 'Edit shape') {
    this.label = label;
  }
  private apply(m: Map<string, unknown>) {
    // pending edits belong to the frame they were made on (they are dropped when the frame changes)
    if (frameNow() !== this.frame) return;
    useKeys.getState().set({ pending: m });
    requestRender();
  }
  do() {
    if (!this.after) {
      this.before = useKeys.getState().pending;
      const m = new Map(this.before);
      const k = pendingKey(this.strokeId, SHAPE_PATH);
      if (this.value) m.set(k, this.value);
      else m.delete(k);
      this.after = m;
    }
    this.apply(this.after);
  }
  undo() {
    if (this.before) this.apply(this.before);
  }
  touched() {
    return { ids: [this.strokeId] };
  }
}

const newShapeTrack = (strokeId: Id): Track => ({ id: newId('tr'), target: strokeId, path: SHAPE_PATH, keys: [] });

/** Put a key at `frame` (replacing the shape of a key already there, keeping its id and type). */
function upsertKey(t: Track, frame: number, shape: ShapeData, mergePins: boolean): void {
  const k = (t.keys as ShapeKeyframe[]).find((x) => Math.abs(x.t - frame) < EPS);
  if (!k) {
    t.keys.push({ id: newId('ky'), t: frame, v: 0, shape } as ShapeKeyframe);
    return;
  }
  const old = k.shape;
  k.shape = shape;
  if (mergePins && old?.pins && shape.pins && old.curve.points.length === shape.curve.points.length) {
    k.shape.pins = [...new Set([...old.pins, ...shape.pins])].sort((a, b) => a - b);
  }
}

/** Anchor (or CV) indices whose data differ between two curves of the same layout. */
function changedPoints(a: Stroke['curve'], b: Stroke['curve']): number[] {
  const out: number[] = [];
  const na = a.nurbs, nb = b.nurbs;
  if (na && nb && na.cvs.length === nb.cvs.length) {
    for (let i = 0; i < na.cvs.length / 3; i++) if ([0, 1, 2].some((c) => Math.abs(na.cvs[i * 3 + c] - nb.cvs[i * 3 + c]) > 1e-9)) out.push(i);
    return out;
  }
  for (let i = 0; i < Math.min(a.points.length, b.points.length) / 9; i++) {
    for (let c = 0; c < 9; c++) if (Math.abs(a.points[i * 9 + c] - b.points[i * 9 + c]) > 1e-9) {
      out.push(i);
      break;
    }
  }
  return out;
}

const tracksInclude = (t: Track) => shapeKeysOf(t).some((k) => !!k.shape.channels);

/** The Edit tool's write path (see the file header). One command (composite) for all strokes. */
export function commitStrokeEdits(next: Stroke[], label: string): Command {
  const frame = frameNow();
  const ks = useKeys.getState();
  const plain: Stroke[] = [];
  const cmds: Command[] = [];
  for (const n of next) {
    const tr = activeShapeTrack(n.id);
    const docStroke = strokeOf(n.id);
    if (!tr || !docStroke) {
      plain.push(n);
      continue;
    }
    const include = tracksInclude(tr);
    const shape = shapeOfStroke(n, include);
    if (!include && (JSON.stringify(n.channels) !== JSON.stringify(docStroke.channels) || JSON.stringify(n.color) !== JSON.stringify(docStroke.color))) {
      // keys without channels: width / colour edits go to the stroke itself
      plain.push({ ...clone(docStroke), channels: clone(n.channels), color: [...n.color] as Stroke['color'] });
    }
    const onKey = shapeKeysOf(tr).find((k) => Math.abs(k.t - frame) < EPS);
    if (onKey) {
      const before = viewStroke(docStroke);
      if (onKey.shape.pins && before.curve.points.length === shape.curve.points.length && !!before.curve.nurbs === !!shape.curve.nurbs) {
        shape.pins = [...new Set([...onKey.shape.pins, ...changedPoints(before.curve, shape.curve)])].sort((a, b) => a - b);
      }
      cmds.push(new ShapeTrackCommand(label, n.id, (t) => {
        if (t) upsertKey(t, frame, shape, false);
        return t ?? null;
      }));
      if (pendingShape(n.id)) cmds.push(new PendingShapeCommand(n.id, undefined, frame, label));
    } else if (ks.autoKey) {
      cmds.push(new ShapeTrackCommand(label, n.id, (t) => {
        const tt = t ?? newShapeTrack(n.id);
        upsertKey(tt, frame, shape, false);
        return tt;
      }));
      if (pendingShape(n.id)) cmds.push(new PendingShapeCommand(n.id, undefined, frame, label));
    } else {
      cmds.push(new PendingShapeCommand(n.id, shape, frame, label));
    }
  }
  if (plain.length) cmds.unshift(new CompositeCommand(label, plain.map((s) => replaceObject(s, label))));
  return new CompositeCommand(label, cmds);
}

// ---------------------------------------------------------------------------- operations

const note = (message: string) => useEditor.setState({ message });

function selectedStrokeIds(): Id[] {
  return useEditor.getState().selection.filter((id) => !!strokeOf(id)?.curve);
}

/** Key shape: store each selected stroke's shown shape at the current frame. */
export function keyShapeSelected(): number {
  const ids = selectedStrokeIds();
  if (!ids.length) {
    note('Key shape: select one or more strokes');
    return 0;
  }
  const frame = frameNow();
  const prefs = useShapeKeyPrefs.getState();
  const es = useEditState.getState();
  const cmds: Command[] = [];
  let partial = 0;
  for (const id of ids) {
    const s = strokeOf(id)!;
    const tr = shapeTrackFor(docStore.doc, id);
    const view = viewStroke(s);
    const pend = pendingShape(id);
    const shape: ShapeData = pend ? clone(pend) : shapeOfStroke(view, prefs.includeChannels);
    if (!prefs.includeChannels) {
      delete shape.channels;
      delete shape.color;
      delete shape.dotWidth;
    } else if (!shape.channels) Object.assign(shape, { channels: clone(view.channels ?? {}), color: [...view.color] });
    const pts = es.level === 'point' ? es.points[id] ?? [] : [];
    const count = view.curve.nurbs ? view.curve.nurbs.cvs.length / 3 : view.curve.points.length / 9;
    const otherKeys = shapeKeysOf(tr).filter((k) => Math.abs(k.t - frame) >= EPS).length;
    if (prefs.selectedOnly && pts.length && pts.length < count && otherKeys > 0) {
      shape.pins = [...pts].sort((a, b) => a - b);
      partial++;
    }
    cmds.push(new ShapeTrackCommand('Key shape', id, (t) => {
      const tt = t ?? newShapeTrack(id);
      upsertKey(tt, frame, shape, !!shape.pins);
      return tt;
    }));
    if (pend) cmds.push(new PendingShapeCommand(id, undefined, frame, 'Key shape'));
  }
  docStore.execute(new CompositeCommand('Key shape', cmds));
  note(`Key shape: frame ${frame}, ${ids.length} stroke${ids.length === 1 ? '' : 's'}${partial ? ` (${partial} partial)` : ''}`);
  requestRender();
  return ids.length;
}

/** Remove one key (by id). Removing the last key removes the track; the stroke keeps that key's shape. */
export function deleteShapeKey(strokeId: Id, keyId: string): void {
  const tr = shapeTrackFor(docStore.doc, strokeId);
  const keys = shapeKeysOf(tr);
  const k = keys.find((x) => x.id === keyId);
  if (!k) return;
  const cmds: Command[] = [];
  if (keys.length === 1) {
    const s = strokeOf(strokeId)!;
    cmds.push(replaceObject(withShape(s, k.shape), 'Delete shape key'));
  }
  cmds.push(new ShapeTrackCommand('Delete shape key', strokeId, (t) => {
    if (t) t.keys = t.keys.filter((x) => x.id !== keyId);
    return t ?? null;
  }));
  docStore.execute(new CompositeCommand('Delete shape key', cmds));
}

function withShape(s: Stroke, shape: ShapeData): Stroke {
  const out = clone(s);
  out.curve = clone(shape.curve);
  if (shape.channels) out.channels = clone(shape.channels);
  if (shape.color) out.color = [...shape.color] as Stroke['color'];
  if (typeof shape.dotWidth === 'number') out.dotWidth = shape.dotWidth;
  return out;
}

/** Remove every shape key of the selected strokes; each keeps the shape it shows at the current frame. */
export function removeAllShapeKeys(ids: Id[] = selectedStrokeIds()): void {
  const cmds: Command[] = [];
  for (const id of ids) {
    const s = strokeOf(id);
    if (!s || !shapeTrackFor(docStore.doc, id)) continue;
    const v = viewStroke(s);
    cmds.push(replaceObject(withShape(s, { curve: v.curve, channels: v.channels, color: v.color, dotWidth: typeof v.dotWidth === 'number' ? v.dotWidth : undefined }), 'Remove shape keys'));
    cmds.push(new ShapeTrackCommand('Remove shape keys', id, () => null));
    if (pendingShape(id)) cmds.push(new PendingShapeCommand(id, undefined, frameNow(), 'Remove shape keys'));
  }
  if (!cmds.length) return note('No shape keys on the selection');
  docStore.execute(new CompositeCommand('Remove shape keys', cmds));
  requestRender();
}

/** Replace a key's shape with what the stroke shows now (current frame). */
export function updateKeyFromCurrent(strokeId: Id, keyId: string): void {
  const s = strokeOf(strokeId);
  if (!s) return;
  const tr = shapeTrackFor(docStore.doc, strokeId);
  const k = shapeKeysOf(tr).find((x) => x.id === keyId);
  if (!k) return;
  const v = viewStroke(s);
  const shape = pendingShape(strokeId) ? clone(pendingShape(strokeId)!) : shapeOfStroke(v, !!k.shape.channels);
  delete shape.pins;
  docStore.execute(new ShapeTrackCommand('Update shape key', strokeId, (t) => {
    const kk = t?.keys.find((x) => x.id === keyId) as ShapeKeyframe | undefined;
    if (kk) kk.shape = shape;
    return t ?? null;
  }));
}

/** Set the interpolation of keys (both sides). */
export function setShapeKeyTypes(entries: { strokeId: Id; keyId: string }[], type: TweenKeyType, side: 'in' | 'out' | 'both' = 'both'): void {
  const by = new Map<Id, string[]>();
  for (const e of entries) by.set(e.strokeId, [...(by.get(e.strokeId) ?? []), e.keyId]);
  const cmds = [...by].map(([sid, kids]) => new ShapeTrackCommand(`Shape key ${type}`, sid, (t) => {
    for (const k of t?.keys ?? []) if (k.id && kids.includes(k.id)) setShapeKeyType(k, type, side);
    return t ?? null;
  }));
  if (cmds.length) docStore.execute(new CompositeCommand(`Shape key ${type}`, cmds));
}

export function setShapeKeyField(strokeId: Id, keyId: string, patch: Partial<ShapeKeyframe>, label = 'Shape key'): void {
  docStore.execute(new ShapeTrackCommand(label, strokeId, (t) => {
    const k = t?.keys.find((x) => x.id === keyId) as ShapeKeyframe | undefined;
    if (k) for (const [f, v] of Object.entries(patch)) {
      if (v === undefined) delete (k as unknown as Record<string, unknown>)[f];
      else (k as unknown as Record<string, unknown>)[f] = clone(v);
    }
    return t ?? null;
  }));
}

/** Shape keys on the current frame of the selected strokes (plus dope-sheet-selected shape keys). */
export function shapeKeysForTypeChange(): { strokeId: Id; keyId: string; key: ShapeKeyframe }[] {
  const out: { strokeId: Id; keyId: string; key: ShapeKeyframe }[] = [];
  const sel = useKeys.getState().selected;
  for (const t of docStore.doc.tracks) {
    if (!isShapeTrack(t)) continue;
    for (const k of shapeKeysOf(t)) if (k.id && sel.has(k.id)) out.push({ strokeId: t.target, keyId: k.id, key: k });
  }
  if (out.length) return out;
  for (const id of selectedStrokeIds()) {
    const k = shapeKeyAt(id);
    if (k?.id) out.push({ strokeId: id, keyId: k.id, key: k });
  }
  return out;
}

/** Alt+K on shape keys: smooth -> linear -> flat -> hold -> custom -> smooth. Returns false when there are none. */
export function cycleShapeKeyTypeOp(): boolean {
  const list = shapeKeysForTypeChange();
  if (!list.length) return false;
  const next = nextKeyType(shapeKeyType(list[0].key, 'out'));
  setShapeKeyTypes(list, next);
  note(`Shape key${list.length > 1 ? 's' : ''}: ${next}`);
  return true;
}

/** Selected strokes refuse structural edits (cut / join) while they have shape keys. */
export function refuseIfShapeKeyed(ids: Id[], what: string): boolean {
  if (!ids.some(hasShapeKeys)) return false;
  note(`${what}: remove the shape keys first (Animate > Remove shape keys); shape-keyed strokes cannot be ${what.toLowerCase()}`);
  return true;
}
