/** View > Show working objects (Alt+G) and one switch per kind (viewport3d/helpers.ts). */
import { requestRender } from '../state/session';
import { useEditor } from '../state/editorStore';
import { HELPER_KINDS, helperShown, toggleHelperKind, toggleHelpers, useHelpers } from '../viewport3d/helpers';
import { registerActions } from './registry';

const say = (message: string) => {
  useEditor.setState({ message });
  requestRender();
};

registerActions([
  {
    id: 'view.helpers', label: 'Show working objects', menu: 'View', group: 'overlays', order: 50, shortcut: 'Alt+G',
    checked: () => useHelpers.getState().all,
    run: () => say(`Working objects ${toggleHelpers() ? 'shown' : 'hidden'} (forces, symmetry, grids, cameras, motion paths)`),
  },
  ...HELPER_KINDS.map(({ kind, label }, i) => ({
    id: `view.helpers.${kind}`, label: `Show ${label}`, menu: 'View', group: 'overlays', order: 51 + i,
    checked: () => helperShown(kind),
    run: () => say(`${label[0].toUpperCase()}${label.slice(1)} ${toggleHelperKind(kind) ? 'shown' : 'hidden'}`),
  })),
]);
