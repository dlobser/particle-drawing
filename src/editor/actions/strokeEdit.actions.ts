/** Stroke editing actions: point level toggle (F8), point operations, curve type, symmetry, resample. */
import '../symmetry/live';
import {
  convertSelected, cutAtSelection, deleteSelectedPoints, everyNth, growPoints, insertPoints, invertPoints, joinSelected,
  reverseSelected, selectAllPoints, selectedStrokes, setClosedSelected, setTypeSelected, shrinkPoints, toggleLevel,
} from '../edit/editActions';
import { useEditState } from '../edit/editState';
import { removeItems } from '../../core';
import { useEditor } from '../state/editorStore';
import { makeReal, removeSymmetry, symmetrize } from '../symmetry/commands';
import { useSymmetryUi } from '../symmetry/state';
import { registerActions } from './registry';

const has = () => selectedStrokes().length > 0;
const pointLevel = () => useEditState.getState().level === 'point';

registerActions([
  { id: 'points.toggleLevel', label: 'Toggle stroke / point level', menu: 'Select', group: 'level', order: 1, shortcut: 'F8', run: toggleLevel },
  {
    // Delete removes selected points at point level, else the selected objects (same as Edit > Delete).
    id: 'points.delete', label: 'Delete points', shortcut: 'Delete', order: 9,
    enabled: () => useEditor.getState().selection.length > 0,
    run(c) {
      if (pointLevel() && deleteSelectedPoints()) return;
      const sel = useEditor.getState().selection;
      if (sel.length) c.store.execute(removeItems(sel, sel.length > 1 ? `Delete ${sel.length} strokes` : 'Delete stroke'));
      useEditor.getState().setSelection([]);
    },
  },
  { id: 'points.selectAll', label: 'Select all points', menu: 'Select', group: 'points', order: 2, shortcut: 'Ctrl+Shift+A', enabled: has, run: selectAllPoints },
  { id: 'points.grow', label: 'Grow point selection', menu: 'Select', group: 'points', order: 3, shortcut: 'Ctrl+=', enabled: has, run: growPoints },
  { id: 'points.shrink', label: 'Shrink point selection', menu: 'Select', group: 'points', order: 4, shortcut: 'Ctrl+-', enabled: has, run: shrinkPoints },
  { id: 'points.invert', label: 'Invert point selection', menu: 'Select', group: 'points', order: 5, shortcut: 'Ctrl+I', enabled: has, run: invertPoints },
  { id: 'points.nth', label: 'Select every 2nd point', menu: 'Select', group: 'points', order: 6, enabled: has, run: () => everyNth(2) },
  {
    id: 'points.soft', label: 'Soft selection on / off', menu: 'Select', group: 'soft', order: 7, shortcut: 'Shift+B',
    run: () => {
      const es = useEditState.getState();
      es.patch({ soft: { ...es.soft, enabled: !es.soft.enabled } });
    },
  },
  { id: 'stroke.insertPoint', label: 'Insert point', menu: 'Stroke', group: 'points', order: 10, shortcut: 'Insert', enabled: has, run: insertPoints },
  { id: 'stroke.cut', label: 'Cut at selected point', menu: 'Stroke', group: 'points', order: 11, enabled: has, run: cutAtSelection },
  { id: 'stroke.join', label: 'Join strokes', menu: 'Stroke', group: 'points', order: 12, shortcut: 'Ctrl+J', enabled: () => selectedStrokes().length > 1, run: joinSelected },
  { id: 'stroke.close', label: 'Close stroke', menu: 'Stroke', group: 'points', order: 13, enabled: has, run: () => setClosedSelected(true) },
  { id: 'stroke.open', label: 'Open stroke', menu: 'Stroke', group: 'points', order: 14, enabled: has, run: () => setClosedSelected(false) },
  { id: 'stroke.reverse', label: 'Reverse direction', menu: 'Stroke', group: 'points', order: 15, enabled: has, run: reverseSelected },
  { id: 'stroke.corner', label: 'Break handles (corner)', menu: 'Stroke', group: 'handles', order: 20, enabled: has, run: () => setTypeSelected('corner') },
  { id: 'stroke.smooth', label: 'Rejoin handles (smooth)', menu: 'Stroke', group: 'handles', order: 21, enabled: has, run: () => setTypeSelected('smooth') },
  { id: 'stroke.symmetric', label: 'Symmetric handles', menu: 'Stroke', group: 'handles', order: 22, enabled: has, run: () => setTypeSelected('symmetric') },
  { id: 'stroke.toBezier', label: 'Convert to Bezier', menu: 'Stroke', group: 'type', order: 30, enabled: has, run: () => convertSelected('bezier') },
  { id: 'stroke.toNurbs', label: 'Convert to NURBS (exact)', menu: 'Stroke', group: 'type', order: 31, enabled: has, run: () => convertSelected('nurbs') },
  { id: 'stroke.toNurbsSmooth', label: 'Convert to smooth NURBS (refit)', menu: 'Stroke', group: 'type', order: 32, enabled: has, run: () => convertSelected('nurbsSmooth') },
  {
    id: 'symmetry.symmetrize', label: 'Symmetrize', menu: 'Stroke', group: 'symmetry', order: 40, enabled: () => useEditor.getState().selection.length > 0,
    run: () => {
      const s = useSymmetryUi.getState().symmetrize;
      symmetrize(structuredClone(s.effect), s.options);
    },
  },
  { id: 'symmetry.makeReal', label: 'Make symmetry real', menu: 'Stroke', group: 'symmetry', order: 41, enabled: has, run: makeReal },
  { id: 'symmetry.remove', label: 'Remove symmetry', menu: 'Stroke', group: 'symmetry', order: 42, enabled: () => useEditor.getState().selection.length > 0, run: removeSymmetry },
  {
    id: 'symmetry.live', label: 'Live symmetry on / off', menu: 'Stroke', group: 'symmetry', order: 43, shortcut: 'Shift+S',
    run: () => useSymmetryUi.getState().set({ live: !useSymmetryUi.getState().live }),
  },
]);
