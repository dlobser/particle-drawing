/** Get/set values on plain objects by dotted path ("reveal.head", "styles.0.density", "transform.t.1"). */

export function splitPath(path: string): string[] {
  return path === '' ? [] : path.split('.');
}

export function getByPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of splitPath(path)) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Set a value, creating intermediate objects (or arrays for numeric parts) as needed. */
export function setByPath(obj: unknown, path: string, value: unknown): void {
  const parts = splitPath(path);
  if (!parts.length) throw new Error('setByPath: empty path');
  let cur = obj as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    let next = cur[p];
    if (next === null || typeof next !== 'object') {
      next = /^\d+$/.test(parts[i + 1]) ? [] : {};
      cur[p] = next;
    }
    cur = next as Record<string, unknown>;
  }
  const last = parts[parts.length - 1];
  if (value === undefined) delete cur[last];
  else cur[last] = value;
}

/** Structured clone for plain JSON data. */
export function clone<T>(v: T): T {
  if (v === undefined || v === null || typeof v !== 'object') return v;
  return structuredClone(v);
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}
