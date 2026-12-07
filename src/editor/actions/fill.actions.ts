/** Stroke menu > Fill group: fill the selection, add / remove outlines, remove fills, fill tool (editor/fill/ops.ts). */
import { isFill } from '../../core/fill';
import { addSelectionToFill, fillSelection, removeFills, removeSelectionFromFill, targetFill } from '../fill/ops';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

const selectedStrokes = () => {
  const sel = new Set(useEditor.getState().selection);
  return docStore.doc.strokes.filter((s) => sel.has(s.id));
};
const hasOutlines = () => selectedStrokes().some((s) => !isFill(s));
const hasFillOrOutline = () => selectedStrokes().length > 0;

registerActions([
  { id: 'fill.selection', label: 'Fill selection', menu: 'Stroke', group: 'fill', order: 60, shortcut: 'Ctrl+Shift+F', enabled: hasOutlines, run: () => void fillSelection() },
  {
    id: 'fill.addHole', label: 'Add selection to fill as hole', menu: 'Stroke', group: 'fill', order: 61, shortcut: 'Alt+H',
    enabled: () => hasOutlines() && !!targetFill(selectedStrokes()), run: () => void addSelectionToFill(),
  },
  { id: 'fill.removeFrom', label: 'Remove from fill', menu: 'Stroke', group: 'fill', order: 62, enabled: hasOutlines, run: () => void removeSelectionFromFill() },
  { id: 'fill.remove', label: 'Remove fill', menu: 'Stroke', group: 'fill', order: 63, enabled: hasFillOrOutline, run: () => void removeFills() },
  { id: 'fill.tool', label: 'Fill tool', menu: 'Stroke', group: 'fill', order: 64, run: () => useEditor.getState().setTool('fill') },
]);
