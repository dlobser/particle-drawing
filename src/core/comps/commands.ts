/**
 * Undoable comp and clip commands (core/comps/ops.ts made undoable).
 *
 * `compEdit(label, edit, mergeKey?)` snapshots the *membership* of every array a comp edit may change (the
 * document's comp content arrays, `doc.comps`, every comp entry's content arrays, every comp layer's
 * `clips`) and the references of `comps / openComp / mainComp`, before and after the edit; undo and redo
 * put those back in place. Object fields are not snapshotted, so the edit must be copy-on-write for
 * objects (ops.ts functions are). Like TimelineCommand, restoring is in place, so commands recorded
 * later that hold the same arrays keep working.
 *
 * `switchComp(id)` swaps the open comp (core/comps/model.ts openCompIn) and reports `reset`, so the engine,
 * selection and panels reload as for a new document; it is a normal undo step, which keeps history
 * linear: an edit made in comp B is only undone after the switch away from B was undone.
 *
 *   const cmd = addClip({ comp: id, start: 12 });
 *   docStore.execute(cmd);
 *   cmd.result?.clip.id;
 */
import { markStructureChanged } from '../lookup';
import type { Command, Touched } from '../commands/command';
import type { Clip, Comp, Id, PDDocument } from '../types';
import { COMP_CONTENT_KEYS, ensureComps, openCompIn } from './model';
import {
  addClipOp, deleteClipsOp, deleteCompOp, duplicateClipOp, duplicateCompOp, moveClipOp, newCompOp, precomposeLayersOp, renameCompOp,
  setClipRemapOp, setClipSpeedOp, setMainCompOp, splitClipOp, stretchClipOp, trimClipOp,
  type AddClipOptions, type NewCompOptions, type PrecomposeOptions,
} from './ops';

interface Slot {
  owner: Record<string, unknown>;
  key: string;
  value: unknown;
  items?: unknown[];
}

const TOP_KEYS: string[] = [...COMP_CONTENT_KEYS, 'comps', 'openComp', 'mainComp'];
const ENTRY_KEYS: string[] = [...COMP_CONTENT_KEYS, 'settings', 'name'];

function capture(doc: PDDocument): Slot[] {
  const slots: Slot[] = [];
  const add = (owner: Record<string, unknown>, key: string) => {
    const value = owner[key];
    slots.push({ owner, key, value, items: Array.isArray(value) ? value.slice() : undefined });
  };
  const top = doc as unknown as Record<string, unknown>;
  for (const k of TOP_KEYS) add(top, k);
  for (const l of doc.layers ?? []) add(l, 'clips');
  for (const c of doc.comps ?? []) {
    for (const k of ENTRY_KEYS) add(c, k);
    for (const l of c.layers ?? []) add(l, 'clips');
  }
  return slots;
}

function restore(doc: PDDocument, slots: Slot[]): void {
  for (const s of slots) {
    if (s.value === undefined) delete s.owner[s.key];
    else {
      if (s.items) (s.value as unknown[]).splice(0, (s.value as unknown[]).length, ...s.items);
      s.owner[s.key] = s.value;
    }
  }
  markStructureChanged(doc);
}

/** Ids whose membership or object changed between two captures (+ the ids of their owners). */
function changedIds(before: Slot[], after: Slot[]): Id[] {
  const ids = new Set<Id>();
  const idOf = (o: unknown) => (o && typeof o === 'object' && typeof (o as { id?: unknown }).id === 'string' ? (o as { id: Id }).id : undefined);
  const prev = new Map<string, Slot>();
  const key = (s: Slot) => `${idOf(s.owner) ?? '#doc'}|${s.key}`;
  for (const s of before) prev.set(key(s), s);
  for (const s of after) {
    const b = prev.get(key(s));
    prev.delete(key(s));
    const a1 = b?.items ?? [], a2 = s.items ?? [];
    if (b && b.value === s.value && a1.length === a2.length && a1.every((x, i) => x === a2[i])) continue;
    const ownerId = idOf(s.owner);
    if (ownerId) ids.add(ownerId);
    const inA = new Set(a1), inB = new Set(a2);
    for (const x of a1) if (!inB.has(x)) { const id = idOf(x); if (id) ids.add(id); }
    for (const x of a2) if (!inA.has(x)) { const id = idOf(x); if (id) ids.add(id); }
  }
  for (const s of prev.values()) {
    const id = idOf(s.owner);
    if (id) ids.add(id);
  }
  return [...ids];
}

export class CompEditCommand<R = void> implements Command {
  private before: Slot[] | null = null;
  private after: Slot[] | null = null;
  private ids: Id[] = [];
  /** What the edit returned (set by the first do()). */
  result: R | undefined;
  constructor(
    readonly label: string,
    private readonly edit: (doc: PDDocument) => R,
    readonly mergeKey?: string,
  ) {}

  do(doc: PDDocument) {
    if (!this.before) {
      ensureComps(doc);
      const before = capture(doc);
      this.result = this.edit(doc); // throws before changing anything on invalid input (ops.ts)
      this.before = before;
      this.after = capture(doc);
      this.ids = changedIds(this.before, this.after);
      markStructureChanged(doc);
    } else restore(doc, this.after!);
  }

  undo(doc: PDDocument) {
    if (this.before) restore(doc, this.before);
  }

  touched(): Touched {
    return { ids: this.ids, structural: true };
  }

  merge(next: Command): boolean {
    if (!(next instanceof CompEditCommand) || !this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = next.after;
    this.ids = [...new Set([...this.ids, ...next.ids])];
    this.result = next.result;
    return true;
  }
}

export function compEdit<R>(label: string, edit: (doc: PDDocument) => R, mergeKey?: string): CompEditCommand<R> {
  return new CompEditCommand(label, edit, mergeKey);
}

/** Make comp `id` the open comp (the document's top level). A `reset` change: everything reloads. */
export class SwitchCompCommand implements Command {
  readonly label: string;
  private prev: Id | undefined;
  constructor(readonly compId: Id, label = 'Open comp') {
    this.label = label;
  }
  do(doc: PDDocument) {
    const prev = openCompIn(doc, this.compId);
    this.prev ??= prev;
  }
  undo(doc: PDDocument) {
    if (this.prev) openCompIn(doc, this.prev);
  }
  touched(): Touched {
    return { ids: [], structural: true, reset: true };
  }
}

// ---------------------------------------------------------------- command factories

export const switchComp = (id: Id) => new SwitchCompCommand(id);
export const newComp = (opts: NewCompOptions = {}) => compEdit<Comp>('New comp', (d) => newCompOp(d, opts));
export const duplicateComp = (id: Id, name?: string) => compEdit<Comp>('Duplicate comp', (d) => duplicateCompOp(d, id, name));
export const renameComp = (id: Id, name: string) => compEdit('Rename comp', (d) => renameCompOp(d, id, name), `renameComp:${id}`);
export const deleteComp = (id: Id, opts: { removeClips?: boolean } = {}) => compEdit('Delete comp', (d) => deleteCompOp(d, id, opts));
export const setMainComp = (id: Id) => compEdit('Set main comp', (d) => setMainCompOp(d, id));

export const addClip = (opts: AddClipOptions) => compEdit<{ layerId: Id; clip: Clip }>('Add clip', (d) => addClipOp(d, opts));
/** Same mergeKey per clip: a drag is one undo step inside a gesture. */
export const moveClip = (clipId: Id, start: number, opts: { layerId?: Id } = {}) => compEdit('Move clip', (d) => moveClipOp(d, clipId, start, opts), `moveClip:${clipId}`);
export const trimClip = (clipId: Id, edge: 'start' | 'end', frame: number) => compEdit('Trim clip', (d) => trimClipOp(d, clipId, edge, frame), `trimClip:${clipId}:${edge}`);
export const stretchClip = (clipId: Id, length: number) => compEdit('Stretch clip', (d) => stretchClipOp(d, clipId, length), `stretchClip:${clipId}`);
export const setClipSpeed = (clipId: Id, speed: number) => compEdit('Clip speed', (d) => setClipSpeedOp(d, clipId, speed), `clipSpeed:${clipId}`);
export const splitClip = (clipId: Id, frame: number) => compEdit<Clip>('Split clip', (d) => splitClipOp(d, clipId, frame));
export const duplicateClip = (clipId: Id, start?: number) => compEdit<{ layerId: Id; clip: Clip }>('Duplicate clip', (d) => duplicateClipOp(d, clipId, start));
export const deleteClips = (clipIds: Id[]) => compEdit('Delete clips', (d) => deleteClipsOp(d, clipIds));
export const setClipRemap = (clipId: Id, on: boolean) => compEdit(on ? 'Time remap on' : 'Time remap off', (d) => setClipRemapOp(d, clipId, on));
export const precompose = (layerIds: Id[], opts: PrecomposeOptions = {}) =>
  compEdit<{ comp: Comp; layerId: Id; clip: Clip }>('Precompose', (d) => precomposeLayersOp(d, layerIds, opts));
