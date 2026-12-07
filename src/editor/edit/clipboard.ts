/**
 * Stroke clipboard: copy / cut / paste / duplicate selected strokes. Paste goes into the active layer
 * at the current frame (an empty frame gets a new drawing, TVPaint style); duplicate puts each copy
 * next to its source in the same drawing. Copies get new ids and seeds; keys are not copied.
 * Each operation is one undo step and selects the new strokes.
 */
import { addStroke, newId, newSeed, removeItems, type Id, type PDDocument, type Stroke } from '../../core';
import { remapFillBoundaries } from '../../core/fill';
import { ensureDrawingForStroke } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { activeLayerId, docStore } from '../state/session';

let clip: Stroke[] = [];

export const strokeClipboardSize = () => clip.length;

/** Selected ids that are strokes, in document order. */
export function selectedStrokeObjects(doc: PDDocument = docStore.doc): Stroke[] {
  const sel = new Set(useEditor.getState().selection);
  return doc.strokes.filter((s) => sel.has(s.id));
}

/** Deep copy with a fresh id and seed. */
export function cloneStroke(s: Stroke): Stroke {
  const c = JSON.parse(JSON.stringify(s)) as Stroke;
  c.id = newId('k');
  c.seed = newSeed();
  return c;
}

/** Where a stroke lives: its layer and drawing ids. */
export function strokeHome(doc: PDDocument, id: Id): { layerId: Id; drawingId: Id; index: number } | null {
  for (const l of doc.layers) for (const d of l.drawings) {
    const i = d.strokes.indexOf(id);
    if (i >= 0) return { layerId: l.id, drawingId: d.id, index: i };
  }
  return null;
}

export function copyStrokes(): number {
  const list = selectedStrokeObjects();
  if (!list.length) return 0;
  clip = list.map((s) => JSON.parse(JSON.stringify(s)) as Stroke);
  useEditor.setState({ message: `Copied ${clip.length} stroke${clip.length === 1 ? '' : 's'}` });
  return clip.length;
}

export function cutStrokes(): number {
  const n = copyStrokes();
  if (!n) return 0;
  const ids = clip.map((s) => s.id);
  docStore.execute(removeItems(ids, n > 1 ? `Cut ${n} strokes` : 'Cut stroke'));
  useEditor.getState().setSelection([]);
  return n;
}

/** Paste the clipboard into the active layer at the current frame. Returns the new ids. */
export function pasteStrokes(): Id[] {
  if (!clip.length) return [];
  const layerId = activeLayerId() ?? docStore.doc.layers[0]?.id;
  if (!layerId) return [];
  const frame = useEditor.getState().frame;
  const label = clip.length > 1 ? `Paste ${clip.length} strokes` : 'Paste stroke';
  docStore.beginGesture(label);
  const ids: Id[] = [];
  try {
    const drawing = ensureDrawingForStroke(layerId, frame);
    if (!drawing) return [];
    // copies first, so copied fills can point at copied outlines (core/fill.ts)
    const copies = clip.map((s) => ({ s, c: cloneStroke(s) }));
    remapFillBoundaries(copies.map((x) => x.c), new Map(copies.map((x) => [x.s.id, x.c.id])));
    for (const { c } of copies) {
      if (c.group && !docStore.doc.nodes.some((n) => n.id === c.group)) delete c.group;
      docStore.execute(addStroke(c, layerId, drawing.id, label));
      ids.push(c.id);
    }
  } finally {
    docStore.endGesture();
  }
  useEditor.getState().setSelection(ids);
  return ids;
}

/** Duplicate the selected strokes in place (same layer and drawing). Returns the new ids. */
export function duplicateStrokes(): Id[] {
  const list = selectedStrokeObjects();
  if (!list.length) return [];
  const label = list.length > 1 ? `Duplicate ${list.length} strokes` : 'Duplicate stroke';
  docStore.beginGesture(label);
  const ids: Id[] = [];
  try {
    const copies = new Map(list.map((s) => [s.id, cloneStroke(s)]));
    remapFillBoundaries([...copies.values()], new Map([...copies].map(([id, c]) => [id, c.id])));
    for (const s of list) {
      const home = strokeHome(docStore.doc, s.id);
      if (!home) continue;
      const c = copies.get(s.id)!;
      docStore.execute(addStroke(c, home.layerId, home.drawingId, label));
      ids.push(c.id);
    }
  } finally {
    docStore.endGesture();
  }
  if (ids.length) useEditor.getState().setSelection(ids);
  return ids;
}
