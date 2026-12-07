/**
 * Keying workflow (spec "keys" > Keying workflow).
 *
 * Key button states: 'none' (unkeyed), 'key' (key on this frame), 'animated' (between keys),
 * 'changed' (value edited but not keyed). Editing an animated property on a frame where it has a
 * key changes that key. Between keys the edit is held as a pending value (shown in the field, key
 * button tinted) until the key button is pressed or the frame changes; with Auto key on it sets a
 * key instead. "Auto key any property" also keys properties that are not animated yet.
 * Vector (vec3) properties use one track per component (`path.0`, `.1`, `.2`); colours are one
 * track with `space: 'oklab'`.
 */
import { completeTransform, findById, getByPath, newId, resolveProperty, type Command, type Id, type PDDocument, type PropertyDef, type Track } from '../../core';
import { evaluateTrackObject, type KeyValue, type TrackLike } from '../../curves/keyframes';
import { setEvaluationOverrides, type EvalOverride } from '../../engine/evaluate';
import type { EditPhase } from '../widgets/NumberField';
import { editProperty } from '../state/edit';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { pendingKey, useKeys } from './keyStore';
import { tracksEdit } from './ops';

export type KeyState = 'none' | 'key' | 'animated' | 'changed';

export const findTrack = (doc: PDDocument, target: Id, path: string): Track | undefined =>
  doc.tracks.find((t) => t.target === target && t.path === path);

const isVec = (def?: PropertyDef) => def?.type === 'vec3';

/** Tracks animating a property (component tracks for vectors). */
export function propertyTracks(doc: PDDocument, target: Id, path: string, def?: PropertyDef): Track[] {
  if (isVec(def)) return [0, 1, 2].map((c) => findTrack(doc, target, `${path}.${c}`)).filter((t): t is Track => !!t);
  const t = findTrack(doc, target, path);
  return t ? [t] : [];
}

/** Evaluated (animated) value at a frame, or the base value if not animated. */
export function animatedValue(doc: PDDocument, target: Id, path: string, def: PropertyDef | undefined, base: unknown, frame: number): unknown {
  if (isVec(def)) {
    const v = [...((base as number[]) ?? [0, 0, 0])];
    let any = false;
    for (let c = 0; c < 3; c++) {
      const tr = findTrack(doc, target, `${path}.${c}`);
      if (tr?.keys.length) {
        v[c] = evaluateTrackObject(tr as TrackLike, frame) as number;
        any = true;
      }
    }
    return any ? v : base;
  }
  const tr = findTrack(doc, target, path);
  if (!tr?.keys.length) return base;
  return evaluateTrackObject(tr as TrackLike, frame);
}

export function displayValue(target: Id, path: string, def: PropertyDef | undefined, base: unknown, frame: number): unknown {
  const p = useKeys.getState().pending.get(pendingKey(target, path));
  if (p !== undefined) return p;
  return animatedValue(docStore.doc, target, path, def, base, frame);
}

export function keyState(target: Id, path: string, def: PropertyDef | undefined, frame: number): KeyState {
  const tracks = propertyTracks(docStore.doc, target, path, def).filter((t) => t.keys.length);
  if (useKeys.getState().pending.has(pendingKey(target, path))) return 'changed';
  if (!tracks.length) return 'none';
  return tracks.some((t) => t.keys.some((k) => Math.abs(k.t - frame) < 1e-3)) ? 'key' : 'animated';
}

export interface KeyEntry {
  target: Id;
  path: string;
  t: number;
  v: KeyValue;
  space?: Track['space'];
}

/** Set keys, keeping the id and tangents of a key already at that time. One undo step. */
export function setKeysCommand(entries: KeyEntry[], label = 'Set key'): Command {
  return tracksEdit(label, (doc) => {
    for (const e of entries) {
      let tr = findTrack(doc, e.target, e.path);
      if (!tr) {
        tr = { id: newId('tr'), target: e.target, path: e.path, keys: [], ...(e.space ? { space: e.space } : {}) };
        doc.tracks.push(tr);
      }
      if (tr.lock) continue;
      const k = tr.keys.find((x) => Math.abs(x.t - e.t) < 1e-3);
      if (k) k.v = structuredClone(e.v);
      else tr.keys.push({ id: newId('ky'), t: e.t, v: structuredClone(e.v) });
    }
  });
}

/** Key entries for one property value (component tracks for vectors, Oklab for colours). */
export function entriesFor(target: Id, path: string, def: PropertyDef | undefined, value: unknown, t: number): KeyEntry[] {
  if (isVec(def)) return (value as number[]).slice(0, 3).map((v, c) => ({ target, path: `${path}.${c}`, t, v }));
  if (def?.type === 'color') return [{ target, path, t, v: [...(value as number[])], space: 'oklab' }];
  if (typeof value === 'number' || Array.isArray(value)) return [{ target, path, t, v: value as KeyValue }];
  if (typeof value === 'boolean') return [{ target, path, t, v: value ? 1 : 0 }];
  return [];
}

function clearPending(target: Id, path: string) {
  const pending = new Map(useKeys.getState().pending);
  if (pending.delete(pendingKey(target, path))) useKeys.getState().set({ pending });
}

/** Key button: key the shown (pending or current) value at the current frame. */
export function keyProperty(target: Id, path: string, def: PropertyDef | undefined, base: unknown) {
  const frame = useEditor.getState().frame;
  const v = displayValue(target, path, def, base, frame);
  const entries = entriesFor(target, path, def, v, frame);
  if (!entries.length) return;
  docStore.execute(setKeysCommand(entries, `Key ${def?.label ?? path}`));
  clearPending(target, path);
}

/** Remove the keys of a property on this frame (Shift-click on the key button). */
export function unkeyProperty(target: Id, path: string, def: PropertyDef | undefined) {
  const frame = useEditor.getState().frame;
  const tracks = propertyTracks(docStore.doc, target, path, def).map((t) => t.id);
  docStore.execute(tracksEdit('Remove key', (doc) => {
    for (const tr of doc.tracks) if (tracks.includes(tr.id) && !tr.lock) tr.keys = tr.keys.filter((k) => Math.abs(k.t - frame) >= 1e-3);
    const keep = doc.tracks.filter((t) => t.keys.length > 0);
    doc.tracks.length = 0;
    doc.tracks.push(...keep);
  }));
  clearPending(target, path);
}

let autoGesture = false;

const TRANSFORM_PART = /^transform\.([trs])$/;

/**
 * Plain (not keyed) edit of a property. A part of a transform on an object without a whole transform
 * (strokes start without one) writes the whole transform, so the rest stays identity instead of missing.
 */
function plainEdit(target: Id, path: string, value: unknown, phase: EditPhase, label?: string) {
  const m = TRANSFORM_PART.exec(path);
  if (m && phase !== 'end') {
    const cur = getByPath(findById(docStore.doc, target), 'transform');
    const whole = completeTransform(cur);
    if (whole !== cur) {
      editProperty(target, 'transform', { ...whole, [m[1]]: value }, phase, label);
      return;
    }
  }
  editProperty(target, path, value, phase, label);
}

/** The property has a key on this frame (any of its component tracks). */
export function hasKeyAt(doc: PDDocument, target: Id, path: string, def: PropertyDef | undefined, frame: number): boolean {
  return propertyTracks(doc, target, path, def).some((t) => t.keys.some((k) => Math.abs(k.t - frame) < 1e-3));
}

/**
 * Widget / manipulator edit of a keyable property:
 *   not animated: a plain property edit (or a first key with "auto key any property");
 *   on a frame where it has a key: that key changes (as with shape keys: the edit is never lost);
 *   between keys with Auto key: a new key;
 *   between keys otherwise: a pending value (shown and rendered at this frame) until keyed or the frame changes.
 * Never writes the un-animated base of an animated property (that would be hidden by the keys).
 */
export function editKeyable(target: Id, path: string, def: PropertyDef | undefined, value: unknown, phase: EditPhase, label?: string) {
  const ks = useKeys.getState();
  const animated = propertyTracks(docStore.doc, target, path, def).some((t) => t.keys.length);
  if (!animated && !(ks.autoKey && ks.autoKeyAll)) {
    plainEdit(target, path, value, phase, label);
    return;
  }
  const frame = useEditor.getState().frame;
  if (ks.autoKey || hasKeyAt(docStore.doc, target, path, def, frame)) {
    if (phase === 'end') {
      if (autoGesture) docStore.endGesture();
      autoGesture = false;
      return;
    }
    if (phase === 'start') {
      docStore.beginGesture(label ?? `Key ${path}`);
      autoGesture = true;
    }
    docStore.execute(setKeysCommand(entriesFor(target, path, def, value, frame), label ?? `Key ${path}`));
    clearPending(target, path);
    return;
  }
  if (phase === 'end') return;
  const pending = new Map(ks.pending);
  pending.set(pendingKey(target, path), structuredClone(value));
  ks.set({ pending });
  requestRender();
}

// pending edits show in the viewport at the frame they were made (engine evaluation overrides)
setEvaluationOverrides(() => {
  const pending = useKeys.getState().pending;
  if (!pending.size) return null;
  const list: EvalOverride[] = [];
  for (const [k, value] of pending) {
    const i = k.indexOf('|');
    list.push({ target: k.slice(0, i), path: k.slice(i + 1), value });
  }
  return { frame: useEditor.getState().frame, list };
});

// pending edits are dropped when the frame changes
let lastFrame = useEditor.getState().frame;
useEditor.subscribe((s) => {
  if (s.frame !== lastFrame) {
    lastFrame = s.frame;
    if (useKeys.getState().pending.size) useKeys.getState().set({ pending: new Map() });
  }
});

/** Base value read helper used by the inspector. */
export function baseValue(target: Id, path: string): unknown {
  const r = resolveProperty(docStore.doc, target, path);
  if (!r) return undefined;
  const v = getByPath(r.container, r.localPath);
  return v === undefined ? r.def?.default : v;
}
