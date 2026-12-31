/** Edit menu: undo, redo, delete selection, select all, re-run dynamics. */
import { rerunWithOffsets, type DynamicsBase } from '../edit/lineCurves';
import { buildChannelCurves, deleteClips, findClip, RAW_STRIDE, removeItems, setProperty, type DocStore, type PenSample, type Stroke } from '../../core';
import { evaluateScene } from '../../engine/evaluate';
import { withOrphanedFills } from '../fill/ops';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

/** Delete the selection: comp clips through deleteClips (their keys go too), everything else through removeItems. One undo step. */
function deleteSelection(store: DocStore) {
  const all = useEditor.getState().selection;
  const clips = all.filter((id) => !!findClip(store.doc, id));
  // fills whose every outline goes are deleted with them (editor/fill/ops.ts)
  const sel = withOrphanedFills(store.doc, all.filter((id) => !clips.includes(id)));
  if (!clips.length && !sel.length) return;
  store.beginGesture(clips.length && !sel.length ? 'Delete clips' : sel.length > 1 ? `Delete ${sel.length} strokes` : 'Delete stroke');
  if (clips.length) store.execute(deleteClips(clips));
  if (sel.length) store.execute(removeItems(sel, sel.length > 1 ? `Delete ${sel.length} strokes` : 'Delete stroke'));
  store.endGesture();
}

registerActions([
  { id: 'edit.undo', label: 'Undo', menu: 'Edit', group: 'history', order: 1, shortcut: 'Ctrl+Z', enabled: (c) => c.store.history.canUndo, run: (c) => void c.store.undo() },
  { id: 'edit.redo', label: 'Redo', menu: 'Edit', group: 'history', order: 2, shortcut: 'Ctrl+Shift+Z', enabled: (c) => c.store.history.canRedo, run: (c) => void c.store.redo() },
  { id: 'edit.redo2', label: 'Redo', shortcut: 'Ctrl+Y', run: (c) => void c.store.redo() },
  {
    id: 'edit.delete',
    label: 'Delete selected',
    menu: 'Edit',
    group: 'sel',
    order: 10,
    shortcut: 'Delete',
    enabled: () => useEditor.getState().selection.length > 0,
    run(c) {
      deleteSelection(c.store);
      useEditor.getState().setSelection([]);
    },
  },
  { id: 'edit.delete2', label: 'Delete selected', shortcut: 'Backspace', run: (c) => deleteSelection(c.store) },
  {
    id: 'edit.selectAll',
    label: 'Select all strokes in frame',
    menu: 'Edit',
    group: 'sel',
    order: 11,
    shortcut: 'Ctrl+A',
    run() {
      const scene = evaluateScene(docStore.doc, useEditor.getState().frame);
      useEditor.getState().setSelection(scene.strokes.map((s) => s.stroke.id));
    },
  },
  { id: 'edit.deselect', label: 'Deselect', menu: 'Edit', group: 'sel', order: 12, shortcut: 'Escape', run: () => useEditor.getState().setSelection([]) },
  {
    id: 'edit.rerunDynamics',
    label: 'Re-run dynamics on selection',
    menu: 'Stroke',
    order: 1,
    enabled: () => useEditor.getState().selection.length > 0,
    run(c) {
      // Rebuild channel curves from each stroke's raw recording with the current brush grid.
      const brush = useEditor.getState().brush;
      c.store.beginGesture('Re-run dynamics');
      for (const id of useEditor.getState().selection) {
        const s = c.store.doc.strokes.find((x) => x.id === id) as Stroke | undefined;
        if (!s?.raw) continue;
        const samples: PenSample[] = [];
        for (let i = 0; i < s.raw.count; i++) {
          const o = i * RAW_STRIDE, d = s.raw.data;
          samples.push({ x: d[o], y: d[o + 1], z: d[o + 2], pressure: d[o + 3], tiltX: d[o + 4], tiltY: d[o + 5], twist: d[o + 6], t: d[o + 7] });
        }
        // manual channel edits are kept as an offset layer (edit/lineCurves.ts rerunWithOffsets)
        const r = rerunWithOffsets(s.channels ?? {}, s.dynamicsBase as DynamicsBase | undefined, buildChannelCurves(samples, brush, s.seed));
        c.store.execute(setProperty(id, 'channels', r.channels));
        c.store.execute(setProperty(id, 'dynamicsBase', r.base));
      }
      c.store.endGesture();
    },
  },
  {
    id: 'stroke.applyLook',
    label: 'Apply active Look to selection',
    menu: 'Stroke',
    order: 2,
    enabled: () => useEditor.getState().selection.length > 0,
    run(c) {
      const look = useEditor.getState().activeLookId ?? c.store.doc.settings.defaultLook;
      c.store.beginGesture('Apply Look');
      for (const id of useEditor.getState().selection) c.store.execute(setProperty(id, 'look', look));
      c.store.endGesture();
    },
  },
  {
    id: 'stroke.applyColour',
    label: 'Apply ink colour to selection',
    menu: 'Stroke',
    order: 3,
    enabled: () => useEditor.getState().selection.length > 0,
    run(c) {
      const color = useEditor.getState().brush.color;
      c.store.beginGesture('Recolour');
      for (const id of useEditor.getState().selection) c.store.execute(setProperty(id, 'color', [...color]));
      c.store.endGesture();
    },
  },
]);
