/**
 * Generic registry used by every extension point (tools, panels, actions, properties, styles,
 * modifiers, node types, importers/exporters). Files register themselves; an index module
 * discovers them with import.meta.glob({ eager: true }).
 *
 * Keep the registry object in its own module (not in the index that runs the glob), otherwise the
 * eager imports execute before the registry is initialised (circular import TDZ).
 */
export interface Registry<T> {
  readonly kind: string;
  register(item: T): T;
  get(id: string): T | undefined;
  require(id: string): T;
  has(id: string): boolean;
  /** Items sorted by `order` (then id). */
  all(): T[];
  /** Listener runs whenever an item is added (useful for HMR). Returns unsubscribe. */
  onChange(fn: () => void): () => void;
}

export function createRegistry<T extends { id: string; order?: number }>(kind: string): Registry<T> {
  const items = new Map<string, T>();
  const listeners = new Set<() => void>();
  let sorted: T[] | null = null;
  return {
    kind,
    register(item) {
      // Re-registering the same id replaces it (hot module reload re-runs the file).
      items.set(item.id, item);
      sorted = null;
      listeners.forEach((l) => l());
      return item;
    },
    get: (id) => items.get(id),
    require(id) {
      const it = items.get(id);
      if (!it) throw new Error(`${kind} "${id}" is not registered`);
      return it;
    },
    has: (id) => items.has(id),
    all() {
      if (!sorted) {
        sorted = [...items.values()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.id.localeCompare(b.id));
      }
      return sorted;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
