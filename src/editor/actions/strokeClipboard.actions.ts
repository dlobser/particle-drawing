/** Edit menu: copy / cut / paste / duplicate strokes (src/editor/edit/clipboard.ts). */
import { copyStrokes, cutStrokes, duplicateStrokes, pasteStrokes, selectedStrokeObjects, strokeClipboardSize } from '../edit/clipboard';
import { registerActions } from './registry';

const hasStrokes = () => selectedStrokeObjects().length > 0;

registerActions([
  { id: 'edit.copyStrokes', label: 'Copy strokes', menu: 'Edit', group: 'clip', order: 5, shortcut: 'Ctrl+C', enabled: hasStrokes, run: () => void copyStrokes() },
  { id: 'edit.cutStrokes', label: 'Cut strokes', menu: 'Edit', group: 'clip', order: 6, shortcut: 'Ctrl+X', enabled: hasStrokes, run: () => void cutStrokes() },
  { id: 'edit.pasteStrokes', label: 'Paste strokes (active layer, this frame)', menu: 'Edit', group: 'clip', order: 7, shortcut: 'Ctrl+V', enabled: () => strokeClipboardSize() > 0, run: () => void pasteStrokes() },
  { id: 'edit.duplicateStrokes', label: 'Duplicate strokes', menu: 'Edit', group: 'clip', order: 8, shortcut: 'Ctrl+D', enabled: hasStrokes, run: () => void duplicateStrokes() },
]);
