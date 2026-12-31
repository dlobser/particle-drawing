/**
 * Exposed parameters (spec "forge" > Exposed parameters): any keyable property can be published under
 * a name so a host (the Forge node) drives it with a number pin.
 *
 *   doc.exposed = [{ name, target, path, min?, max? }]          (stored in the document, undoable)
 *
 * Overrides are runtime values held by the host, never written into the file. They apply at
 * evaluation time: `withExposedOverrides(doc, values)` returns the document the evaluator sees, in
 * which each overridden property has that value as its base, with its keys and its own driver stack
 * removed (a pin replaces keys and drivers). Drivers on *other* properties that read it (Link,
 * expressions) see the pinned value, because they read the base. Untouched objects are shared, so
 * the result is cheap and callers can diff by identity.
 */
import { clone, getByPath, setByPath } from './path';
import { locate } from './lookup';
import { SETTINGS_ID, type Id, type PDDocument } from './types';

export interface ExposedParam {
  /** Pin name (unique in the document). */
  name: string;
  target: Id;
  path: string;
  /** Optional range (values are clamped to it; also the pin's slider range in hosts). */
  min?: number;
  max?: number;
}

export function exposedList(doc: PDDocument): ExposedParam[] {
  const raw = doc.exposed;
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is ExposedParam => !!e && typeof e === 'object' && typeof (e as ExposedParam).name === 'string' && typeof (e as ExposedParam).target === 'string' && typeof (e as ExposedParam).path === 'string');
}

/** Pin-friendly name: letters, digits, space, _ - . ; trimmed; at most 40 characters. */
export function sanitizeExposedName(s: string): string {
  return s.replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** `base`, or `base 2`, `base 3`... so the name is unique among doc.exposed (ignoring `except`). */
export function uniqueExposedName(doc: PDDocument, base: string, except?: ExposedParam): string {
  const taken = new Set(exposedList(doc).filter((e) => e !== except).map((e) => e.name));
  const b = sanitizeExposedName(base) || 'param';
  if (!taken.has(b)) return b;
  for (let i = 2; ; i++) if (!taken.has(`${b} ${i}`)) return `${b} ${i}`;
}

export function findExposed(doc: PDDocument, target: Id, path: string): ExposedParam | undefined {
  return exposedList(doc).find((e) => e.target === target && e.path === path);
}

/** Clamp to the entry's range when it has one. */
export function clampExposed(e: ExposedParam, v: number): number {
  let x = v;
  if (typeof e.min === 'number' && Number.isFinite(e.min)) x = Math.max(e.min, x);
  if (typeof e.max === 'number' && Number.isFinite(e.max)) x = Math.min(e.max, x);
  return x;
}

/**
 * The document with exposed overrides applied (see the file comment). `values` maps pin names to
 * numbers; names without a finite value are left alone. Returns `doc` itself when nothing applies.
 */
export function withExposedOverrides(doc: PDDocument, values: Readonly<Record<string, number | undefined>>): PDDocument {
  const active: { e: ExposedParam; v: number }[] = [];
  for (const e of exposedList(doc)) {
    const v = values[e.name];
    if (typeof v === 'number' && Number.isFinite(v) && locate(doc, e.target)) active.push({ e, v: clampExposed(e, v) });
  }
  if (!active.length) return doc;
  const key = (t: Id, p: string) => `${t}|${p}`;
  const hit = new Set(active.map(({ e }) => key(e.target, e.path)));
  const out: PDDocument = { ...doc };
  // keys and own driver stacks of overridden properties go (the pin replaces them)
  if (doc.tracks.some((t) => hit.has(key(t.target, t.path)))) out.tracks = doc.tracks.filter((t) => !hit.has(key(t.target, t.path)));
  if (doc.drivers?.some((d) => hit.has(key(d.target, d.path)))) out.drivers = doc.drivers.filter((d) => !hit.has(key(d.target, d.path)));
  // copy each touched object once, then set the values
  const copies = new Map<Id, Record<string, unknown>>();
  for (const { e, v } of active) {
    let obj = copies.get(e.target);
    if (!obj) {
      const loc = locate(doc, e.target)!;
      obj = clone(loc.object);
      copies.set(e.target, obj);
      if (loc.collection === 'settings') out.settings = obj as unknown as PDDocument['settings'];
      else if (loc.collection === 'clips') {
        // a clip (core/comps): copy its comp layer with the clip replaced
        const li = doc.layers.indexOf(loc.layer!);
        const layers = out.layers === doc.layers ? [...doc.layers] : out.layers;
        const layer = layers[li] === loc.layer ? { ...loc.layer!, clips: [...((loc.layer!.clips as unknown[]) ?? [])] } : layers[li];
        (layer.clips as unknown[])[loc.index] = obj;
        layers[li] = layer;
        out.layers = layers;
      } else {
        const arr = (out[loc.collection] === doc[loc.collection] ? [...(doc[loc.collection] as unknown[])] : (out[loc.collection] as unknown[]));
        arr[loc.index] = obj;
        (out as Record<string, unknown>)[loc.collection] = arr;
      }
    }
    // a property stored as a non-number (e.g. a colour channel array) is left alone
    const cur = getByPath(obj, e.path);
    if (cur === undefined || typeof cur === 'number') setByPath(obj, e.path, v);
  }
  return out;
}

/** Ids whose objects differ by identity between two documents (and whether membership changed). */
export function changedIds(prev: PDDocument, next: PDDocument): { ids: Id[]; structural: boolean } {
  const ids: Id[] = [];
  let structural = false;
  if (prev.settings !== next.settings) ids.push(SETTINGS_ID);
  for (const c of ['nodes', 'layers', 'strokes', 'looks', 'curves', 'tracks', 'assets'] as const) {
    const a = prev[c] as unknown as { id: Id }[], b = next[c] as unknown as { id: Id }[];
    if (a === b) continue;
    if (a.length !== b.length) structural = true;
    const before = new Map(a.map((o) => [o.id, o]));
    for (const o of b) {
      const old = before.get(o.id);
      if (!old) structural = true;
      if (old !== o) ids.push(o.id);
      before.delete(o.id);
    }
    if (before.size) {
      structural = true;
      ids.push(...before.keys());
    }
  }
  return { ids, structural };
}
