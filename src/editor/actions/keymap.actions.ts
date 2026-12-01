/** Preferences > Keymap, and view commands the painter keymap needs (Shift+R resets view rotation). */
import { useKeymapUi } from '../app/KeymapEditor';
import { useEditor } from '../state/editorStore';
import { defaultLayout } from '../state/workspaces';
import { registerActions } from './registry';

registerActions([
  {
    id: 'view.resetLayout', label: 'Reset panel layout (this workspace)', menu: 'View', group: 'ui', order: 7.5,
    run: () => {
      const s = useEditor.getState();
      const d = defaultLayout(s.workspace);
      for (const area of ['left', 'right', 'bottom'] as const) s.setArea(area, d[area]);
    },
  },
  { id: 'prefs.keymap', label: 'Preferences: Keymap…', menu: 'Edit', group: 'prefs', order: 90, run: () => useKeymapUi.setState({ open: true }) },
  {
    id: 'view.resetRotation', label: 'Reset view rotation', menu: 'View', group: 'rot', order: 5.5,
    run: () => useEditor.getState().setView((v) => ({ ...v, rotation: 0 })),
  },
]);
