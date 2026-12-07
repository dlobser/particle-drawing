/** Animate menu: Animate On (dialog with redo) and Clear Animate On, for the selected strokes. */
import { clearAnimateOn, openAnimateOn } from '../animateon/AnimateOnDialog';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

const selectedStrokes = () => {
  const ids = new Set(docStore.doc.strokes.map((s) => s.id));
  return useEditor.getState().selection.filter((id) => ids.has(id));
};

registerActions([
  { id: 'animateOn.open', dynamic: 'drawon', label: 'Animate On…', menu: 'Animate', group: 'drawon', order: 1, shortcut: 'Ctrl+Shift+D', enabled: () => selectedStrokes().length > 0, run: () => openAnimateOn(selectedStrokes()) },
  { id: 'animateOn.clear', dynamic: 'drawon', label: 'Clear Animate On', menu: 'Animate', group: 'drawon', order: 2, enabled: () => selectedStrokes().length > 0, run: () => clearAnimateOn(selectedStrokes()) },
]);
