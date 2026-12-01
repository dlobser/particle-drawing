/** Built-in commands. Feature code can write its own Command classes or use mutate(). */
import { markStructureChanged, findStrokeHome, findById } from '../lookup';
import { clone, getByPath, setByPath } from '../path';
import { coerceValue } from '../properties/registry';
import { resolveProperty } from '../properties/resolve';
import type { CollectionName, Drawing, Id, PDDocument, Stroke } from '../types';
import type { Command, Touched } from './command';

/** Set one property by path. Consecutive sets of the same target+path merge (one undo step per drag). */
export class SetPropertyCommand implements Command {
  readonly label: string;
  private before: unknown;
  private captured = false;
  constructor(public readonly target: Id, public readonly path: string, private value: unknown, label?: string) {
    this.label = label ?? `Set ${path}`;
  }
  private container(doc: PDDocument) {
    const r = resolveProperty(doc, this.target, this.path);
    if (!r) throw new Error(`SetProperty: unknown target ${this.target}`);
    return r;
  }
  do(doc: PDDocument) {
    const r = this.container(doc);
    if (!this.captured) {
      this.before = clone(getByPath(r.container, r.localPath));
      this.captured = true;
    }
    const v = r.def ? coerceValue(r.def, this.value) : this.value;
    setByPath(r.container, r.localPath, clone(v));
  }
  undo(doc: PDDocument) {
    const r = this.container(doc);
    setByPath(r.container, r.localPath, clone(this.before));
  }
  touched(): Touched {
    return { ids: [this.target] };
  }
  merge(next: Command): boolean {
    if (next instanceof SetPropertyCommand && next.target === this.target && next.path === this.path) {
      this.value = next.value;
      return true;
    }
    return false;
  }
}

export function setProperty(target: Id, path: string, value: unknown, label?: string): Command {
  return new SetPropertyCommand(target, path, value, label);
}

/** Add an object to a top-level collection. */
export function addItem(collection: CollectionName, item: { id: Id }, index?: number, label?: string): Command {
  return {
    label: label ?? `Add ${collection.replace(/s$/, '')}`,
    do(doc) {
      const arr = doc[collection] as unknown as { id: Id }[];
      if (index === undefined || index >= arr.length) arr.push(item);
      else arr.splice(index, 0, item);
      markStructureChanged(doc);
    },
    undo(doc) {
      const arr = doc[collection] as unknown as { id: Id }[];
      const i = arr.findIndex((x) => x.id === item.id);
      if (i >= 0) arr.splice(i, 1);
      markStructureChanged(doc);
    },
    touched: () => ({ ids: [item.id], structural: true }),
  };
}

/** Remove objects (any collections) by id. Strokes are also removed from their drawings. */
export function removeItems(ids: Id[], label = 'Delete'): Command {
  type Removed = { collection: CollectionName; index: number; item: { id: Id } };
  type Unlinked = { drawing: Drawing; index: number; id: Id };
  let removed: Removed[] = [];
  let unlinked: Unlinked[] = [];
  return {
    label,
    do(doc) {
      removed = [];
      unlinked = [];
      const set = new Set(ids);
      for (const layer of doc.layers) {
        for (const drawing of layer.drawings) {
          for (let i = drawing.strokes.length - 1; i >= 0; i--) {
            if (set.has(drawing.strokes[i])) {
              unlinked.push({ drawing, index: i, id: drawing.strokes[i] });
              drawing.strokes.splice(i, 1);
            }
          }
        }
      }
      for (const c of ['nodes', 'layers', 'strokes', 'looks', 'curves', 'tracks', 'assets'] as CollectionName[]) {
        const arr = doc[c] as unknown as { id: Id }[];
        for (let i = arr.length - 1; i >= 0; i--) {
          if (set.has(arr[i].id)) {
            removed.push({ collection: c, index: i, item: arr[i] });
            arr.splice(i, 1);
          }
        }
      }
      markStructureChanged(doc);
    },
    undo(doc) {
      for (let k = removed.length - 1; k >= 0; k--) {
        const r = removed[k];
        (doc[r.collection] as unknown as { id: Id }[]).splice(r.index, 0, r.item);
      }
      for (let k = unlinked.length - 1; k >= 0; k--) {
        const u = unlinked[k];
        u.drawing.strokes.splice(u.index, 0, u.id);
      }
      markStructureChanged(doc);
    },
    touched: () => ({ ids: [...ids], structural: true }),
  };
}

/** Add a stroke and place it at the end of a drawing's stroke list. */
export function addStroke(stroke: Stroke, layerId: Id, drawingId: Id, label = 'Draw stroke'): Command {
  return {
    label,
    do(doc) {
      const drawing = findDrawing(doc, layerId, drawingId);
      doc.strokes.push(stroke);
      drawing.strokes.push(stroke.id);
      markStructureChanged(doc);
    },
    undo(doc) {
      const drawing = findDrawing(doc, layerId, drawingId);
      const i = doc.strokes.findIndex((s) => s.id === stroke.id);
      if (i >= 0) doc.strokes.splice(i, 1);
      const j = drawing.strokes.lastIndexOf(stroke.id);
      if (j >= 0) drawing.strokes.splice(j, 1);
      markStructureChanged(doc);
    },
    touched: () => ({ ids: [stroke.id, layerId], structural: true }),
  };
}

function findDrawing(doc: PDDocument, layerId: Id, drawingId: Id): Drawing {
  const layer = doc.layers.find((l) => l.id === layerId);
  const d = layer?.drawings.find((x) => x.id === drawingId);
  if (!d) throw new Error(`No drawing ${drawingId} on layer ${layerId}`);
  return d;
}

/**
 * Escape hatch: a command from a pair of functions. `apply` and `revert` must be exact inverses.
 * Prefer this over ad-hoc mutation; it keeps undo and change notifications working.
 */
export function mutate(
  label: string,
  touched: Touched,
  apply: (doc: PDDocument) => void,
  revert: (doc: PDDocument) => void,
): Command {
  return {
    label,
    do(doc) {
      apply(doc);
      if (touched.structural) markStructureChanged(doc);
    },
    undo(doc) {
      revert(doc);
      if (touched.structural) markStructureChanged(doc);
    },
    touched: () => touched,
  };
}

/** Replace a whole object (by id) with a new version; undo restores the previous one. */
export function replaceObject<T extends { id: Id }>(next: T, label = 'Edit'): Command {
  let prev: T | undefined;
  const swap = (doc: PDDocument, value: T) => {
    const cur = findById<T>(doc, next.id);
    if (!cur) throw new Error(`replaceObject: ${next.id} not found`);
    const out = clone(cur);
    for (const k of Object.keys(cur)) delete (cur as Record<string, unknown>)[k];
    Object.assign(cur, clone(value));
    return out;
  };
  return {
    label,
    do(doc) {
      prev = swap(doc, next);
    },
    undo(doc) {
      if (prev) swap(doc, prev);
    },
    touched: () => ({ ids: [next.id] }),
  };
}

export { findStrokeHome };
