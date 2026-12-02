/**
 * Ink <-> selection colour actions (Stroke menu, Colour panel buttons):
 *  - Apply ink colour to selected strokes (Ctrl+Alt+C): one undo step for all strokes.
 *  - Pick ink colour from the selection: the first selected stroke's colour becomes the ink colour.
 */
import type { RGBA, Stroke } from '../../core';
import { addRecent, setInk } from '../drawing/colorOps';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { closeManyEdit, setMany } from '../widgets/multiEdit';
import { registerActions } from './registry';

/** Selected strokes in selection order. */
export function selectedStrokesInOrder(): Stroke[] {
  const sel = useEditor.getState().selection;
  const byId = new Map(docStore.doc.strokes.map((s) => [s.id, s]));
  return sel.map((id) => byId.get(id)).filter((s): s is Stroke => !!s);
}

/** Set the ink colour on every selected stroke as one undo step. Returns the number of strokes changed. */
export function applyInkToSelection(): number {
  const strokes = selectedStrokesInOrder();
  if (!strokes.length) return 0;
  closeManyEdit();
  const ink = useEditor.getState().brush.color;
  docStore.execute(
    setMany(
      strokes.map((s) => ({ target: s.id, path: 'color' })),
      strokes.map(() => [...ink] as RGBA),
      strokes.length === 1 ? 'Apply ink colour' : `Apply ink colour to ${strokes.length} strokes`,
    ),
  );
  addRecent(ink);
  requestRender();
  return strokes.length;
}

/** Make the first selected stroke's colour the ink colour. Returns false when no stroke is selected. */
export function pickInkFromSelection(): boolean {
  const s = selectedStrokesInOrder()[0];
  if (!s) return false;
  setInk([...s.color] as RGBA);
  return true;
}

const hasStrokes = () => selectedStrokesInOrder().length > 0;

registerActions([
  { id: 'stroke.applyInk', label: 'Apply ink colour to selected strokes', menu: 'Stroke', group: 'colour', order: 50, shortcut: 'Ctrl+Alt+C', enabled: hasStrokes, run: () => void applyInkToSelection() },
  { id: 'stroke.pickInk', label: 'Pick ink colour from selected stroke', menu: 'Stroke', group: 'colour', order: 51, enabled: hasStrokes, run: () => void pickInkFromSelection() },
]);
