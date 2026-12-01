/** Drawing tool actions: colour A/B swap, swatches, eraser modes. */
import { addSwatch, inkColor, swapColors } from '../drawing/colorOps';
import { useDrawing } from '../drawing/drawingState';
import { useEditor } from '../state/editorStore';
import { registerActions } from './registry';

const DRAW: ('draw' | 'edit')[] = ['draw', 'edit'];

registerActions([
  { id: 'color.swap', label: 'Swap colours A/B', menu: 'Stroke', group: 'colour', order: 80, shortcut: 'X', workspaces: DRAW, run: () => swapColors() },
  { id: 'color.addSwatch', label: 'Add ink colour to swatches', menu: 'Stroke', group: 'colour', order: 81, workspaces: DRAW, run: () => addSwatch(inkColor()) },
  {
    id: 'eraser.cycleMode', label: 'Eraser mode: next', menu: 'Stroke', group: 'colour', order: 82, shortcut: 'Shift+K', workspaces: DRAW,
    run: () => {
      const order = ['whole', 'cut', 'soft'] as const;
      const d = useDrawing.getState();
      const next = order[(order.indexOf(d.eraserMode) + 1) % order.length];
      d.set({ eraserMode: next });
      useEditor.setState({ message: `Eraser: ${next}` });
    },
  },
  {
    id: 'prefs.pen', label: 'Preferences: pen and tablet', menu: 'Edit', group: 'prefs', order: 90, workspaces: DRAW,
    run: () => useEditor.getState().setArea('right', { active: 'penPrefs', collapsed: false }),
  },
]);
