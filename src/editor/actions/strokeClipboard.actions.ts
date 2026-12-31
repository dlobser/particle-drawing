/** Edit menu: copy / cut / paste / duplicate strokes (src/editor/edit/clipboard.ts). */
import { copyStrokes, cutStrokes, duplicateStrokes, pasteStrokes, selectedStrokeObjects, strokeClipboardSize } from '../edit/clipboard';
import { copyMeansCells, noteStrokesCopied, pasteMeansCells, pasteMeansClips } from '../frames/clipContext';
import { registerActions } from './registry';

// Ctrl+C / X / V are shared with the timeline's cell and clip clipboards: clipContext says which one they mean
const hasStrokes = () => selectedStrokeObjects().length > 0 && !copyMeansCells();
const copied = (n: number) => void (n && noteStrokesCopied());

registerActions([
  { id: 'edit.copyStrokes', label: 'Copy strokes', menu: 'Edit', group: 'clip', order: 5, shortcut: 'Ctrl+C', enabled: hasStrokes, run: () => copied(copyStrokes()) },
  { id: 'edit.cutStrokes', label: 'Cut strokes', menu: 'Edit', group: 'clip', order: 6, shortcut: 'Ctrl+X', enabled: hasStrokes, run: () => copied(cutStrokes()) },
  { id: 'edit.pasteStrokes', label: 'Paste strokes (active layer, this frame)', menu: 'Edit', group: 'clip', order: 7, shortcut: 'Ctrl+V', enabled: () => strokeClipboardSize() > 0 && !pasteMeansCells() && !pasteMeansClips(), run: () => void pasteStrokes() },
  { id: 'edit.duplicateStrokes', label: 'Duplicate strokes', menu: 'Edit', group: 'clip', order: 8, shortcut: 'Ctrl+D', enabled: () => selectedStrokeObjects().length > 0, run: () => void duplicateStrokes() },
]);
