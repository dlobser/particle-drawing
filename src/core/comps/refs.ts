/**
 * Id references inside plain document data (pure). Ids are `<prefix><10 base36>` strings (core/ids.ts),
 * so a string equal to a known id is a reference to it wherever it sits: this lets comp operations find
 * and rewrite references in fields this build does not know (constraints, effect stacks, drivers ...).
 */
import { newId } from '../ids';
import type { Id } from '../types';

const isNumberArray = (v: unknown[]) => v.length > 0 && typeof v[0] === 'number';

/** Every `id` field (string) of every object inside `data`. */
export function collectIds(data: unknown, out = new Set<Id>()): Set<Id> {
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      if (!isNumberArray(v)) for (const x of v) walk(x);
      return;
    }
    const o = v as Record<string, unknown>;
    if (typeof o.id === 'string') out.add(o.id);
    for (const k in o) walk(o[k]);
  };
  walk(data);
  return out;
}

/** Strings inside `data` (anywhere, keys excluded) that are in `ids`. */
export function referencedIds(data: unknown, ids: ReadonlySet<Id>, out = new Set<Id>()): Set<Id> {
  const walk = (v: unknown) => {
    if (typeof v === 'string') {
      if (ids.has(v)) out.add(v);
      return;
    }
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      if (!isNumberArray(v)) for (const x of v) walk(x);
      return;
    }
    for (const k in v as Record<string, unknown>) walk((v as Record<string, unknown>)[k]);
  };
  walk(data);
  return out;
}

/** Deep copy of `data` with every string found in `map` replaced by its value (numeric arrays copied flat). */
export function remapIds<T>(data: T, map: ReadonlyMap<Id, Id>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return map.get(v) ?? v;
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return isNumberArray(v) ? v.slice() : v.map(walk);
    const out: Record<string, unknown> = {};
    for (const k in v as Record<string, unknown>) out[k] = walk((v as Record<string, unknown>)[k]);
    return out;
  };
  return walk(data) as T;
}

/** A fresh id with the same prefix as `old` (`k` for strokes, `n` for nodes ...). */
export function freshIdLike(old: Id): Id {
  const prefix = old.length > 10 ? old.slice(0, old.length - 10) : 'x';
  return newId(prefix);
}

/** old id -> fresh id for every id in `ids`. */
export function freshIdMap(ids: Iterable<Id>): Map<Id, Id> {
  const m = new Map<Id, Id>();
  for (const id of ids) m.set(id, freshIdLike(id));
  return m;
}
