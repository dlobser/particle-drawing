/**
 * Forces menu: add any force type, vector fields, echoes (add / bake), tools. Also wires the force
 * and field viewport guides (pane overlay hook) and the brush binding (forces riding the brush).
 */
import { FORCE_KINDS, KIND_LABEL } from '../../engine/forces/record';
import { addForce, bakeEchoesToStrokes, newField, setEcho } from '../forces/commands';
import '../forces/brushBind';
import { drawForcesOverlay } from '../forces/overlay';
import { useForcesUi } from '../forces/state';
import { useEditor } from '../state/editorStore';
import { paneOverlayHooks } from '../viewport3d/overlay';
import { registerActions } from './registry';

if (!paneOverlayHooks.includes(drawForcesOverlay)) paneOverlayHooks.push(drawForcesOverlay);

const strokeSel = (c: { store: { doc: { strokes: { id: string }[] } } }) => {
  const sel = useEditor.getState().selection;
  return sel.filter((id) => c.store.doc.strokes.some((s) => s.id === id));
};

registerActions([
  ...FORCE_KINDS.filter((k) => k !== 'lattice' && k !== 'collide' && k !== 'audio').map((k, i) => ({
    id: `forces.add.${k}`, dynamic: 'forces' as const, label: `Add ${KIND_LABEL[k]}`, menu: 'Forces', group: i < 6 ? 'add' : 'more', order: i,
    run: () => {
      useForcesUi.getState().set({ addKind: k });
      addForce(k);
    },
  })),
  { id: 'forces.tool', dynamic: 'forces', label: 'Force tool', menu: 'Forces', group: 'tools', order: 1, run: () => useEditor.getState().setTool('force') },
  { id: 'forces.fieldPaint', dynamic: 'forces', label: 'Paint vector field', menu: 'Forces', group: 'tools', order: 2, run: () => useEditor.getState().setTool('fieldPaint') },
  { id: 'forces.newField', dynamic: 'forces', label: 'New vector field', menu: 'Forces', group: 'fields', order: 1, run: () => useForcesUi.getState().set({ activeField: newField() }) },
  {
    id: 'echo.add', dynamic: 'echo', label: 'Add echo to selected strokes', menu: 'Forces', group: 'echo', order: 1,
    enabled: (c) => strokeSel(c).length > 0,
    run: (c) => {
      c.store.beginGesture('Add echo');
      for (const id of strokeSel(c)) setEcho(id, true);
      c.store.endGesture();
    },
  },
  {
    id: 'echo.bake', dynamic: 'echo', label: 'Bake echoes to strokes', menu: 'Forces', group: 'echo', order: 2,
    enabled: (c) => strokeSel(c).length > 0,
    run: (c) => bakeEchoesToStrokes(strokeSel(c)),
  },
]);
