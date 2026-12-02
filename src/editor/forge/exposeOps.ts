/**
 * Exposed parameters in the editor (spec "forge" > Exposed parameters): commands that add, edit and
 * remove `doc.exposed` entries (core/exposed.ts). Undoable; the live link sends them to Forge nodes.
 */
import { mutate, type Id } from '../../core';
import { exposedList, findExposed, sanitizeExposedName, uniqueExposedName, type ExposedParam } from '../../core/exposed';
import { docStore } from '../state/session';

const list = () => exposedList(docStore.doc);

function replaceList(label: string, next: ExposedParam[], touched: Id[]) {
  const prev = docStore.doc.exposed;
  docStore.execute(mutate(label, { ids: touched }, (d) => { d.exposed = next; }, (d) => { if (prev === undefined) delete d.exposed; else d.exposed = prev; }));
}

export const isExposed = (target: Id, path: string) => !!findExposed(docStore.doc, target, path);

/** Expose a property under a name (asks for one when not given). Returns the entry or null. */
export function exposeProperty(target: Id, path: string, label?: string, name?: string): ExposedParam | null {
  const existing = findExposed(docStore.doc, target, path);
  if (existing) return existing;
  const asked = name ?? (typeof window !== 'undefined' ? window.prompt('Expose to Forge as (pin name):', uniqueExposedName(docStore.doc, label ?? path.split('.').pop() ?? 'param')) : null);
  if (asked === null || asked === undefined) return null;
  const e: ExposedParam = { name: uniqueExposedName(docStore.doc, sanitizeExposedName(asked) || label || path), target, path };
  replaceList('Expose to Forge', [...list(), e], [target]);
  return e;
}

export function unexposeProperty(target: Id, path: string) {
  const e = findExposed(docStore.doc, target, path);
  if (e) replaceList('Remove from Forge pins', list().filter((x) => x !== e), [target]);
}

/** Rename or set the range of an entry (by its current name). */
export function editExposed(name: string, patch: Partial<Pick<ExposedParam, 'name' | 'min' | 'max'>>) {
  const cur = list().find((e) => e.name === name);
  if (!cur) return;
  const next: ExposedParam = { ...cur, ...patch };
  if (patch.name !== undefined) next.name = uniqueExposedName(docStore.doc, patch.name, cur);
  for (const k of ['min', 'max'] as const) if (next[k] === undefined || !Number.isFinite(next[k]!)) delete next[k];
  replaceList('Edit Forge pin', list().map((e) => (e === cur ? next : e)), [cur.target]);
}
