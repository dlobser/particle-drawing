/**
 * Undoable driver edits (doc.drivers) and the editor helpers around them: add / patch / remove
 * drivers, type an expression, link two properties, bake a driven property to keys. Every edit
 * snapshots the driver list (and the tracks for bake) so undo restores exactly; edits with the same
 * merge key inside a gesture are one undo step (dragging a driver's amount).
 */
import { create } from 'zustand';
import { newId, SETTINGS_ID, type Command, type Id, type PDDocument, type Track } from '../../core';
import {
  createDriver, drivenValueAt, driverEntries, nodeKey, objectIdByName, objectName, type Driver, type DriverEntry, type DriverType,
} from '../../core/drivers';
import { toDisplayExpression, toStoredExpression } from '../../core/expr';
import { findAudioTrack } from '../../core/audio';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';

/** The property the Drivers panel is editing. */
export const useDriverUi = create<{ focus: { target: Id; path: string; label?: string } | null; set(p: { focus: { target: Id; path: string; label?: string } | null }): void }>()((set) => ({
  focus: null,
  set: (p) => set(p),
}));

class DriversEdit implements Command {
  private before: { drivers: DriverEntry[]; tracks?: Track[] };
  private after: { drivers: DriverEntry[]; tracks?: Track[] };
  constructor(readonly label: string, before: { drivers: DriverEntry[]; tracks?: Track[] }, after: { drivers: DriverEntry[]; tracks?: Track[] }, private ids: Id[], readonly mergeKey?: string) {
    this.before = structuredClone(before);
    this.after = structuredClone(after);
  }
  private put(doc: PDDocument, s: { drivers: DriverEntry[]; tracks?: Track[] }) {
    doc.drivers = structuredClone(s.drivers);
    if (s.tracks) {
      doc.tracks.length = 0;
      doc.tracks.push(...structuredClone(s.tracks));
    }
  }
  do(doc: PDDocument) {
    this.put(doc, this.after);
  }
  undo(doc: PDDocument) {
    this.put(doc, this.before);
  }
  touched() {
    return { ids: this.ids };
  }
  merge(next: Command): boolean {
    if (!(next instanceof DriversEdit) || !this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = next.after;
    return true;
  }
}

/** Ids whose evaluated values may change when these entries change (targets + members). */
function touchedIds(doc: PDDocument, entries: DriverEntry[]): Id[] {
  const out = new Set<Id>();
  for (const e of entries) {
    out.add(e.target);
    if (e.members) for (const s of doc.strokes) out.add(s.id);
  }
  return [...out];
}

/** Apply `fn` to a copy of the driver entries as one command. */
export function editDrivers(label: string, fn: (entries: DriverEntry[]) => DriverEntry[] | void, mergeKey?: string, withTracks?: (tracks: Track[]) => Track[] | void): void {
  const doc = docStore.doc;
  const before = { drivers: driverEntries(doc), tracks: withTracks ? doc.tracks : undefined };
  const work = structuredClone(driverEntries(doc));
  const after = (fn(work) ?? work).filter((e) => e.stack.length > 0);
  let tracks: Track[] | undefined;
  if (withTracks) {
    const t = structuredClone(doc.tracks);
    tracks = withTracks(t) ?? t;
  }
  docStore.execute(new DriversEdit(label, before, { drivers: after, tracks }, [SETTINGS_ID, ...touchedIds(doc, [...before.drivers, ...after])], mergeKey));
  requestRender();
}

export function findEntry(doc: PDDocument, target: Id, path: string): DriverEntry | undefined {
  return driverEntries(doc).find((e) => e.target === target && e.path === path && !e.members);
}

function entryIn(entries: DriverEntry[], target: Id, path: string, members = false): DriverEntry {
  let e = entries.find((x) => x.target === target && x.path === path && !!x.members === members);
  if (!e) {
    e = { id: newId('drvs'), target, path, stack: [], ...(members ? { members: true } : {}) };
    entries.push(e);
  }
  return e;
}

/** Is the target a group / surface / layer whose strokes inherit (members entries)? */
export function canDriveMembers(doc: PDDocument, target: Id): boolean {
  return doc.layers.some((l) => l.id === target) || doc.nodes.some((n) => n.id === target && (n.type === 'group' || n.type === 'surface'));
}

export function addDriver(target: Id, path: string, type: DriverType, fields: Partial<Driver> = {}, opt: { members?: boolean } = {}): Id {
  const doc = docStore.doc;
  const d = createDriver(type, fields);
  if (type === 'audio' && !(fields as { track?: string }).track) {
    const t = (Array.isArray(doc.settings.audio) ? (doc.settings.audio as { id: Id }[]) : [])[0];
    if (t) (d as { track: Id }).track = t.id;
  }
  editDrivers(`Add ${type} driver`, (es) => {
    entryIn(es, target, path, opt.members).stack.push(d);
  });
  useDriverUi.getState().set({ focus: { target, path } });
  return d.id;
}

export function patchDriver(target: Id, path: string, driverId: Id, patch: Partial<Driver>, label = 'Edit driver', phase?: 'start' | 'change' | 'end' | 'commit', members = false): void {
  if (phase === 'start') docStore.beginGesture(label);
  if (phase === 'end') {
    docStore.endGesture();
    return;
  }
  editDrivers(label, (es) => {
    const e = es.find((x) => x.target === target && x.path === path && !!x.members === members);
    const i = e?.stack.findIndex((d) => d.id === driverId) ?? -1;
    if (e && i >= 0) e.stack[i] = { ...e.stack[i], ...patch } as Driver;
  }, phase === 'change' ? `drv:${driverId}:${Object.keys(patch).join()}` : undefined);
}

export function removeDriver(target: Id, path: string, driverId: Id, members = false): void {
  editDrivers('Remove driver', (es) => {
    const e = es.find((x) => x.target === target && x.path === path && !!x.members === members);
    if (e) e.stack = e.stack.filter((d) => d.id !== driverId);
  });
}

export function moveDriver(target: Id, path: string, driverId: Id, dir: -1 | 1, members = false): void {
  editDrivers('Reorder drivers', (es) => {
    const e = es.find((x) => x.target === target && x.path === path && !!x.members === members);
    if (!e) return;
    const i = e.stack.findIndex((d) => d.id === driverId), j = i + dir;
    if (i < 0 || j < 0 || j >= e.stack.length) return;
    [e.stack[i], e.stack[j]] = [e.stack[j], e.stack[i]];
  });
}

export function removeDrivers(target: Id, path: string, members = false): void {
  editDrivers('Remove drivers', (es) => es.filter((e) => !(e.target === target && e.path === path && !!e.members === members)));
}

/** Disable (or re-enable) every driver of a property. */
export function toggleDrivers(target: Id, path: string, members = false): void {
  const e = driverEntries(docStore.doc).find((x) => x.target === target && x.path === path && !!x.members === members);
  if (!e) return;
  const on = !e.stack.some((d) => d.enabled);
  editDrivers(on ? 'Enable drivers' : 'Disable drivers', (es) => {
    const x = es.find((y) => y.id === e.id);
    if (x) x.stack = x.stack.map((d) => ({ ...d, enabled: on }));
  });
}

// ---------------------------------------------------------------- expressions

/** Name an id for display in a formula (objects and audio tracks). */
export function displayName(doc: PDDocument, id: Id): string | undefined {
  const t = findAudioTrack(doc, id);
  if (t && t.id === id) return t.name;
  const n = objectName(doc, id);
  return n === id ? undefined : n;
}

export const exprToDisplay = (doc: PDDocument, stored: string) => toDisplayExpression(stored, (id) => displayName(doc, id));
export const exprToStored = (doc: PDDocument, display: string) =>
  toStoredExpression(display, (fn, name) => (fn === 'audio' ? findAudioTrack(doc, name)?.id : objectIdByName(doc, name)));

/** The property's expression (display form), if it has one. */
export function expressionOf(doc: PDDocument, target: Id, path: string): string | undefined {
  const d = findEntry(doc, target, path)?.stack.find((x) => x.type === 'expression');
  return d && d.type === 'expression' ? exprToDisplay(doc, d.expr) : undefined;
}

/**
 * Typed `= formula` in a number field: set (or replace) the property's expression driver.
 * An empty formula removes it.
 */
export function setExpression(target: Id, path: string, display: string): void {
  const doc = docStore.doc;
  const text = display.trim();
  editDrivers(text ? 'Set expression' : 'Remove expression', (es) => {
    const e = entryIn(es, target, path);
    const i = e.stack.findIndex((d) => d.type === 'expression');
    if (!text) {
      if (i >= 0) e.stack.splice(i, 1);
      return;
    }
    const expr = exprToStored(doc, text);
    if (i >= 0) e.stack[i] = { ...e.stack[i], expr, enabled: true } as Driver;
    else e.stack.push(createDriver('expression', { expr }));
  });
}

/** Link: `dest` follows `source` (drag one property label onto another). */
export function linkProperties(source: { target: Id; path: string }, dest: { target: Id; path: string }): void {
  if (source.target === dest.target && source.path === dest.path) return;
  addDriver(dest.target, dest.path, 'link', { source: source.target, path: source.path });
}

// ---------------------------------------------------------------- bake

/** Frame range to bake: in/out marks, else the whole project. */
export function bakeRange(): [number, number] {
  const s = docStore.doc.settings;
  return [typeof s.rangeIn === 'number' ? s.rangeIn : 0, typeof s.rangeOut === 'number' ? s.rangeOut : s.frames - 1];
}

/**
 * Bake to keys: write the driven value on every `step` frames of [from, to] as keys of the
 * property (replacing keys in that range), then remove its drivers. One undo step.
 */
export function bakeToKeys(target: Id, path: string, from: number, to: number, step = 1): number {
  const doc = docStore.doc;
  const values: { t: number; v: number }[] = [];
  for (let f = from; f <= to; f += Math.max(1, step)) {
    const r = drivenValueAt(doc, target, path, f);
    if (typeof r.value === 'number') values.push({ t: f, v: r.value });
  }
  if (!values.length) return 0;
  editDrivers(
    'Bake drivers to keys',
    (es) => es.filter((e) => !(e.target === target && e.path === path && !e.members)),
    undefined,
    (tracks) => {
      let tr = tracks.find((t) => t.target === target && t.path === path);
      if (!tr) {
        tr = { id: newId('tr'), target, path, keys: [] };
        tracks.push(tr);
      }
      tr.keys = tr.keys.filter((k) => k.t < from || k.t > to);
      for (const { t, v } of values) tr.keys.push({ id: newId('ky'), t, v, in: 'linear', out: 'linear' });
      tr.keys.sort((a, b) => a.t - b.t);
    },
  );
  return values.length;
}

export const currentFrame = () => useEditor.getState().frame;
export const driverKey = nodeKey;
