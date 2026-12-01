/** Drawing tool actions: colour A/B swap, swatches, eraser modes. */
import { addSwatch, inkColor, swapColors } from '../drawing/colorOps';
import { useDrawing } from '../drawing/drawingState';
import { useEditor } from '../state/editorStore';
import { requestRender } from '../state/session';
import { registerActions } from './registry';

const DRAW: ('draw' | 'edit')[] = ['draw', 'edit'];

function toggleGuide(key: 'grid' | 'safe' | 'thirds') {
  const d = useDrawing.getState();
  d.set({ guides: { ...d.guides, [key]: !d.guides[key] } });
  requestRender();
}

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
  { id: 'guides.grid', label: 'Guides: grid', menu: 'View', group: 'guides', order: 70, shortcut: "Ctrl+'", run: () => toggleGuide('grid') },
  { id: 'guides.safe', label: 'Guides: action / title safe', menu: 'View', group: 'guides', order: 71, run: () => toggleGuide('safe') },
  { id: 'guides.thirds', label: 'Guides: thirds', menu: 'View', group: 'guides', order: 72, run: () => toggleGuide('thirds') },
  {
    id: 'reference.panel', label: 'Reference image / video…', menu: 'View', group: 'guides', order: 73,
    run: () => useEditor.getState().setArea('right', { active: 'reference', collapsed: false }),
  },
  {
    id: 'prefs.pen', label: 'Preferences: pen and tablet', menu: 'Edit', group: 'prefs', order: 90, workspaces: DRAW,
    run: () => useEditor.getState().setArea('right', { active: 'penPrefs', collapsed: false }),
  },
]);
