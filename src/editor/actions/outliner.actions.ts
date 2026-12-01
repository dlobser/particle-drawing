/** Outliner / organisation actions: group, isolate. */
import { groupSelection, toggleIsolate } from '../outliner/commands';
import { useEditor } from '../state/editorStore';
import { registerActions } from './registry';

registerActions([
  { id: 'outliner.group', label: 'Group selection', menu: 'Select', group: 'organise', order: 20, shortcut: 'Ctrl+Shift+G', enabled: () => useEditor.getState().selection.length > 0, run: () => void groupSelection() },
  { id: 'outliner.isolate', label: 'Isolate selection / show all', menu: 'Select', group: 'organise', order: 21, shortcut: 'Shift+I', run: toggleIsolate },
]);
