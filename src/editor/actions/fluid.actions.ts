/**
 * Forces menu > Fluid: add a fluid to the plane / selection, mark selected strokes as emitters or walls,
 * Run / cancel / clear the sim. Also wires the fluid viewport overlay (domain, emitters, walls).
 */
import { addFluidToPlane, addFluidToSelection, activeFluid, cancelFluidSim, clearFluidSim, markStrokes, runFluidSim } from '../fluid/commands';
import { drawFluidOverlay } from '../fluid/overlay';
import { useFluidUi } from '../fluid/state';
import { useEditor } from '../state/editorStore';
import { paneOverlayHooks } from '../viewport3d/overlay';
import { registerActions } from './registry';

if (!paneOverlayHooks.includes(drawFluidOverlay)) paneOverlayHooks.push(drawFluidOverlay);

const selectedStrokes = (c: { store: { doc: { strokes: { id: string }[] } } }) => {
  const sel = useEditor.getState().selection;
  return sel.filter((id) => c.store.doc.strokes.some((s) => s.id === id));
};

registerActions([
  { id: 'fluid.addPlane', dynamic: 'fluid', label: 'Add fluid to plane', menu: 'Forces', group: 'fluid', order: 1, run: () => void addFluidToPlane() },
  { id: 'fluid.addSelection', dynamic: 'fluid', label: 'Add fluid around selection', menu: 'Forces', group: 'fluid', order: 2, enabled: (c) => selectedStrokes(c).length > 0, run: () => void addFluidToSelection() },
  { id: 'fluid.markEmitter', dynamic: 'fluid', label: 'Mark as fluid emitter', menu: 'Forces', group: 'fluid', order: 3, enabled: (c) => selectedStrokes(c).length > 0, run: (c) => markStrokes(selectedStrokes(c), 'emitter') },
  { id: 'fluid.markWall', dynamic: 'fluid', label: 'Mark as fluid wall', menu: 'Forces', group: 'fluid', order: 4, enabled: (c) => selectedStrokes(c).length > 0, run: (c) => markStrokes(selectedStrokes(c), 'wall') },
  { id: 'fluid.unmark', dynamic: 'fluid', label: 'Clear fluid marking', menu: 'Forces', group: 'fluid', order: 5, enabled: (c) => selectedStrokes(c).length > 0, run: (c) => markStrokes(selectedStrokes(c), 'none') },
  { id: 'fluid.run', dynamic: 'fluid', label: 'Run fluid sim', menu: 'Forces', group: 'fluid', order: 6, enabled: () => !!activeFluid() && !useFluidUi.getState().run,
    run: () => { const n = activeFluid(); if (n) void runFluidSim(n.id); } },
  { id: 'fluid.cancel', dynamic: 'fluid', label: 'Cancel fluid sim', menu: 'Forces', group: 'fluid', order: 7, enabled: () => !!useFluidUi.getState().run, run: () => cancelFluidSim() },
  { id: 'fluid.clear', dynamic: 'fluid', label: 'Clear fluid sim', menu: 'Forces', group: 'fluid', order: 8, enabled: () => !!activeFluid()?.sim,
    run: () => { const n = activeFluid(); if (n) clearFluidSim(n.id); } },
]);
