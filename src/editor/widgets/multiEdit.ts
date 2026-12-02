/**
 * Multi-object editing for the Inspector: shared/mixed value computation, one batch command that sets a
 * property on many objects (one undo step, one document change event), and an edit session that turns
 * a drag (or a burst of colour picker events) into ONE gesture with at most one document update per
 * animation frame.
 */
import { getByPath, resolveProperty, setProperty, type Command, type Id, type PDDocument, type PropertyDef, type Touched } from '../../core';
import { clone, setByPath } from '../../core/path';
import { coerceValue } from '../../core/properties/registry';
import { hsvToRgb, rgbToHsv } from '../drawing/color';
import { entriesFor, keyState, propertyTracks, setKeysCommand, type KeyEntry, type KeyState } from '../keys/keying';
import { pendingKey, useKeys } from '../keys/keyStore';
import { tracksEdit } from '../keys/ops';
import { docStore, requestRender } from '../state/session';
import { useEditor } from '../state/editorStore';
import type { EditPhase } from './NumberField';

// ------------------------------------------------------------------------------------------ shared value

export interface Shared<T = unknown> {
  /** True when the values are not all equal. */
  mixed: boolean;
  /** The common value, or the first value when mixed. */
  value: T;
  /** Distinct values (at most `limit`), in order of first appearance. */
  distinct: T[];
}

const EPS = 1e-6;

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b));
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => valuesEqual(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    return ka.length === kb.length && ka.every((k) => valuesEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}

/** Shared value of a list of values (empty list: not mixed, undefined). */
export function sharedValue<T = unknown>(values: readonly T[], limit = 4): Shared<T> {
  const distinct: T[] = [];
  let mixed = false;
  for (const v of values) {
    if (distinct.some((d) => valuesEqual(d, v))) continue;
    if (distinct.length) mixed = true;
    if (distinct.length < limit) distinct.push(v);
  }
  return { mixed, value: distinct[0] as T, distinct };
}

/** Mean of numeric values (display value of a mixed number field). */
export const meanOf = (values: readonly number[]): number => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

/** Key state of many objects: the common state, or 'mixed' when they differ. */
export function sharedKeyState(states: readonly KeyState[]): KeyState | 'mixed' {
  const s = sharedValue(states as KeyState[]);
  return s.mixed ? 'mixed' : (s.value ?? 'none');
}

// ------------------------------------------------------------------------------------------ colour

/** Set the hue of `orig` by `deltaDeg`, keeping its saturation, value and alpha. */
export function shiftHue(orig: readonly number[], deltaDeg: number): number[] {
  const [h, s, v] = rgbToHsv(orig[0], orig[1], orig[2]);
  const [r, g, b] = hsvToRgb(h + deltaDeg, s, v);
  return [r, g, b, orig[3] ?? 1];
}

/** New colour = picked RGB with each object's own alpha. */
export const keepAlpha = (picked: readonly number[], orig: readonly number[]): number[] => [picked[0], picked[1], picked[2], orig[3] ?? 1];

/** Hue difference in degrees between two colours, wrapped to -180..180. */
export function hueDelta(from: readonly number[], to: readonly number[]): number {
  const d = rgbToHsv(to[0], to[1], to[2])[0] - rgbToHsv(from[0], from[1], from[2])[0];
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

// ------------------------------------------------------------------------------------------ batch command

export interface ManyEntry {
  target: Id;
  path: string;
}

/**
 * Set one value per entry as a single undo step. Consecutive batches over the same entries merge (a
 * drag inside a gesture stays one command), keeping the ORIGINAL values for undo.
 */
export class SetManyCommand implements Command {
  readonly label: string;
  private before: unknown[] = [];
  private captured = false;
  constructor(public readonly entries: readonly ManyEntry[], private values: readonly unknown[], label?: string) {
    this.label = label ?? `Set ${entries.length} objects`;
    if (values.length !== entries.length) throw new Error('SetMany: values and entries differ in length');
  }
  private apply(doc: PDDocument, values: readonly unknown[]) {
    this.entries.forEach((e, i) => {
      const r = resolveProperty(doc, e.target, e.path);
      if (!r) return;
      const v = r.def ? coerceValue(r.def, values[i]) : values[i];
      setByPath(r.container, r.localPath, clone(v));
    });
  }
  do(doc: PDDocument) {
    if (!this.captured) {
      this.before = this.entries.map((e) => {
        const r = resolveProperty(doc, e.target, e.path);
        return r ? clone(getByPath(r.container, r.localPath)) : undefined;
      });
      this.captured = true;
    }
    this.apply(doc, this.values);
  }
  undo(doc: PDDocument) {
    this.apply(doc, this.before);
  }
  touched(): Touched {
    return { ids: [...new Set(this.entries.map((e) => e.target))] };
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetManyCommand) || next.entries.length !== this.entries.length) return false;
    if (!next.entries.every((e, i) => e.target === this.entries[i].target && e.path === this.entries[i].path)) return false;
    this.values = next.values;
    return true;
  }
}

export const setMany = (entries: readonly ManyEntry[], values: readonly unknown[], label?: string): Command => new SetManyCommand(entries, values, label);

// ------------------------------------------------------------------------------------------ edit session

export interface ManyEditSpec {
  targets: readonly Id[];
  /** Full property path on each target (including any prefix). */
  path: string;
  def?: PropertyDef;
  label: string;
}

/** Current stored value per target. */
export function readMany(doc: PDDocument, targets: readonly Id[], path: string, def?: PropertyDef): unknown[] {
  return targets.map((t) => {
    const r = resolveProperty(doc, t, path);
    const v = r ? getByPath(r.container, r.localPath) : undefined;
    return v === undefined ? def?.default : v;
  });
}

interface Session {
  key: string;
  spec: ManyEditSpec;
  origs: unknown[];
  explicit: boolean; // closed by an 'end' phase (otherwise by idle timeout)
  latest: unknown[] | null;
  raf: ReturnType<typeof setTimeout> | number | null;
  timer: ReturnType<typeof setTimeout> | null;
}

let session: Session | null = null;
const BURST_MS = 400;

const schedule = (fn: () => void): number | ReturnType<typeof setTimeout> =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 0);
const unschedule = (h: number | ReturnType<typeof setTimeout>) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(h as number) : clearTimeout(h as ReturnType<typeof setTimeout>));

const specKey = (s: ManyEditSpec) => `${s.path}|${s.targets.join(',')}`;

/** Is this target's property animated (so edits go to a key or a pending value, not the base)? */
function isAnimated(doc: PDDocument, id: Id, path: string, def?: PropertyDef): boolean {
  return !!def?.keyable && propertyTracks(doc, id, path, def).some((t) => t.keys.length);
}

/** Apply values to targets now: base set for plain ones, keys / pending for animated ones. */
function applyNow(spec: ManyEditSpec, values: readonly unknown[]) {
  const doc = docStore.doc;
  const ks = useKeys.getState();
  const frame = useEditor.getState().frame;
  const plain: ManyEntry[] = [];
  const plainValues: unknown[] = [];
  const keyEntries: KeyEntry[] = [];
  let pending: Map<string, unknown> | null = null;
  spec.targets.forEach((t, i) => {
    const animated = isAnimated(doc, t, spec.path, spec.def);
    if (!animated && !(spec.def?.keyable && ks.autoKey && ks.autoKeyAll)) {
      plain.push({ target: t, path: spec.path });
      plainValues.push(values[i]);
    } else if (ks.autoKey) {
      keyEntries.push(...entriesFor(t, spec.path, spec.def, values[i], frame));
    } else {
      pending ??= new Map(ks.pending);
      pending.set(pendingKey(t, spec.path), structuredClone(values[i]));
    }
  });
  if (plain.length) docStore.execute(new SetManyCommand(plain, plainValues, spec.label));
  if (keyEntries.length) docStore.execute(setKeysCommand(keyEntries, spec.label));
  if (pending) {
    ks.set({ pending });
    requestRender();
  }
}

function flush(s: Session) {
  if (s.raf !== null) unschedule(s.raf);
  s.raf = null;
  const v = s.latest;
  s.latest = null;
  if (!v) return;
  // an undo (or anything else) may have closed the gesture already: do not start a stray undo step
  if (!docStore.history.inGesture) return;
  applyNow(s.spec, v);
}

/** End the open session, if any: flush the pending frame and close the gesture. */
export function closeManyEdit() {
  const s = session;
  if (!s) return;
  session = null;
  if (s.timer) clearTimeout(s.timer);
  flush(s);
  if (docStore.history.inGesture) docStore.endGesture();
}

function open(spec: ManyEditSpec, explicit: boolean): Session {
  closeManyEdit();
  docStore.beginGesture(spec.label);
  session = { key: specKey(spec), spec, origs: readMany(docStore.doc, spec.targets, spec.path, spec.def), explicit, latest: null, raf: null, timer: null };
  return session;
}

/**
 * Edit a property on many objects. `compute(orig, i)` returns the new value for object i from its
 * ORIGINAL value (taken when the drag / burst began, so relative edits do not compound).
 *
 * - 'start' .. 'change'* .. 'end': one gesture (one undo step); at most one document update per frame.
 * - 'commit': one command. For colours a burst of commits (native picker drag) is coalesced into one
 *   undo step: the gesture closes after a short idle time or when another property is edited.
 */
export function editMany(spec: ManyEditSpec, compute: (orig: unknown, index: number) => unknown, phase: EditPhase) {
  const key = specKey(spec);
  if (session && session.key !== key) closeManyEdit();
  if (phase === 'end') {
    closeManyEdit();
    return;
  }
  if (phase === 'start' || !session) {
    if (phase === 'commit' && spec.def?.type !== 'color') {
      closeManyEdit();
      const origs = readMany(docStore.doc, spec.targets, spec.path, spec.def);
      applyNow(spec, origs.map(compute));
      return;
    }
    open(spec, phase !== 'commit');
  }
  const s = session as Session | null;
  if (!s) return;
  s.latest = s.origs.map(compute);
  if (phase === 'start') {
    flush(s); // immediate feedback on the first event
    return;
  }
  if (s.raf === null) s.raf = schedule(() => flush(s));
  if (!s.explicit) {
    if (s.timer) clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      if (session === s) closeManyEdit();
    }, BURST_MS);
  }
}

// ------------------------------------------------------------------------------------------ keys

/** Key the shown value of a property on every target at the current frame: one undo step. */
export function keyMany(targets: readonly Id[], path: string, def: PropertyDef | undefined, valueOf: (target: Id) => unknown) {
  closeManyEdit();
  const frame = useEditor.getState().frame;
  const entries = targets.flatMap((t) => entriesFor(t, path, def, valueOf(t), frame));
  if (!entries.length) return;
  docStore.execute(setKeysCommand(entries, `Key ${def?.label ?? path}`));
  const pending = new Map(useKeys.getState().pending);
  let changed = false;
  for (const t of targets) changed = pending.delete(pendingKey(t, path)) || changed;
  if (changed) useKeys.getState().set({ pending });
}

/** Remove the keys on this frame of a property on every target: one undo step. */
export function unkeyMany(targets: readonly Id[], path: string, def: PropertyDef | undefined) {
  closeManyEdit();
  const frame = useEditor.getState().frame;
  const ids = new Set(targets.flatMap((t) => propertyTracks(docStore.doc, t, path, def).map((tr) => tr.id)));
  if (ids.size) {
    docStore.execute(
      tracksEdit('Remove key', (doc) => {
        for (const tr of doc.tracks) if (ids.has(tr.id) && !tr.lock) tr.keys = tr.keys.filter((k) => Math.abs(k.t - frame) >= 1e-3);
        const keep = doc.tracks.filter((t) => t.keys.length > 0);
        doc.tracks.length = 0;
        doc.tracks.push(...keep);
      }),
    );
  }
  const pending = new Map(useKeys.getState().pending);
  let changed = false;
  for (const t of targets) changed = pending.delete(pendingKey(t, path)) || changed;
  if (changed) useKeys.getState().set({ pending });
}

export const manyKeyStates = (targets: readonly Id[], path: string, def: PropertyDef | undefined, frame: number): KeyState[] =>
  targets.map((t) => keyState(t, path, def, frame));

/** Convenience for single-object style callers/tests: plain setProperty command. */
export const setOne = setProperty;
