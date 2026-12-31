/**
 * Fast id lookup over a document. The index is cached per document and rebuilt lazily when a
 * structural change (add/remove) is reported with markStructureChanged(). Commands that add or
 * remove objects must call it (the built-in ones do).
 */
import { COLLECTIONS, SETTINGS_ID, type CollectionName, type Id, type Layer, type PDDocument } from './types';

export interface Located {
  /** 'clips': a clip inside a comp layer (`layer` holds it; core/comps). */
  collection: CollectionName | 'settings' | 'clips';
  object: Record<string, unknown>;
  index: number;
  /** For clips: the comp layer whose `clips[index]` is the object. */
  layer?: Layer;
}

const cache = new WeakMap<PDDocument, Map<Id, Located>>();

export function markStructureChanged(doc: PDDocument): void {
  cache.delete(doc);
}

function build(doc: PDDocument): Map<Id, Located> {
  const m = new Map<Id, Located>();
  for (const c of COLLECTIONS) {
    const arr = doc[c] as unknown as Record<string, unknown>[];
    arr.forEach((object, index) => m.set(object.id as Id, { collection: c, object, index }));
  }
  // clips of comp layers are addressable like top-level objects (tracks, setProperty, drivers)
  for (const layer of doc.layers) {
    if (layer.kind !== 'comp' || !Array.isArray(layer.clips)) continue;
    (layer.clips as Record<string, unknown>[]).forEach((object, index) => m.set(object.id as Id, { collection: 'clips', object, index, layer }));
  }
  return m;
}

function stale(doc: PDDocument, hit: Located): boolean {
  if (hit.collection === 'settings') return false;
  if (hit.collection === 'clips') return !hit.layer || !doc.layers.includes(hit.layer) || (hit.layer.clips as unknown[] | undefined)?.[hit.index] !== hit.object;
  return (doc[hit.collection] as unknown[])[hit.index] !== hit.object;
}

export function locate(doc: PDDocument, id: Id): Located | undefined {
  if (id === SETTINGS_ID) return { collection: 'settings', object: doc.settings, index: 0 };
  let m = cache.get(doc);
  if (!m) cache.set(doc, (m = build(doc)));
  const hit = m.get(id);
  // Guard against stale entries if someone forgot markStructureChanged.
  if (hit && stale(doc, hit)) {
    cache.delete(doc);
    return locate(doc, id);
  }
  return hit;
}

export function findById<T = Record<string, unknown>>(doc: PDDocument, id: Id): T | undefined {
  return locate(doc, id)?.object as T | undefined;
}

/** Layer + drawing that contain a stroke, if any. */
export function findStrokeHome(doc: PDDocument, strokeId: Id) {
  for (const layer of doc.layers) {
    for (const drawing of layer.drawings) {
      const i = drawing.strokes.indexOf(strokeId);
      if (i >= 0) return { layer, drawing, index: i };
    }
  }
  return undefined;
}
