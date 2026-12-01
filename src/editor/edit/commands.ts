/** Undoable commands for stroke edits, built on the core command helpers. */
import {
  CompositeCommand, clone, findById, findStrokeHome, markStructureChanged, replaceObject, removeItems, type Command, type Id,
  type PDDocument, type Stroke,
} from '../../core';

/** Replace several strokes at once (one undo step). */
export function replaceStrokes(next: Stroke[], label: string): Command {
  return new CompositeCommand(label, next.map((s) => replaceObject(s, label)));
}

/** Insert new strokes right after `afterId` in its drawing (or at the end of the doc's strokes). */
export function insertStrokesAfter(afterId: Id, strokes: Stroke[], label = 'Add strokes'): Command {
  const items = strokes.map((s) => clone(s));
  return {
    label,
    do(doc: PDDocument) {
      const home = findStrokeHome(doc, afterId);
      const si = doc.strokes.findIndex((s) => s.id === afterId);
      doc.strokes.splice(si >= 0 ? si + 1 : doc.strokes.length, 0, ...items);
      if (home) home.drawing.strokes.splice(home.index + 1, 0, ...items.map((s) => s.id));
      markStructureChanged(doc);
    },
    undo(doc: PDDocument) {
      const ids = new Set(items.map((s) => s.id));
      doc.strokes = doc.strokes.filter((s) => !ids.has(s.id));
      for (const l of doc.layers) for (const d of l.drawings) d.strokes = d.strokes.filter((id) => !ids.has(id));
      markStructureChanged(doc);
    },
    touched: () => ({ ids: [afterId, ...items.map((s) => s.id)], structural: true }),
  };
}

export function deleteStrokes(ids: Id[], label = 'Delete strokes'): Command {
  return removeItems(ids, label);
}

export function getStroke(doc: PDDocument, id: Id): Stroke | undefined {
  return findById<Stroke>(doc, id);
}

/** Set a field on many objects (one undo step). Value undefined deletes the field. */
export function setFieldOn(ids: Id[], field: string, value: unknown, label: string): Command {
  const before = new Map<Id, unknown>();
  const had = new Map<Id, boolean>();
  return {
    label,
    do(doc) {
      for (const id of ids) {
        const o = findById<Record<string, unknown>>(doc, id);
        if (!o) continue;
        if (!before.has(id)) {
          before.set(id, clone(o[field]));
          had.set(id, field in o);
        }
        if (value === undefined) delete o[field];
        else o[field] = clone(value);
      }
    },
    undo(doc) {
      for (const id of ids) {
        const o = findById<Record<string, unknown>>(doc, id);
        if (!o) continue;
        if (had.get(id)) o[field] = clone(before.get(id));
        else delete o[field];
      }
    },
    touched: () => ({ ids: [...ids] }),
  };
}
