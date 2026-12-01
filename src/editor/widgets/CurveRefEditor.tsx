/**
 * Edits a shared curve asset referenced by id (doc.curves). If the reference is empty it offers to
 * create a curve. Editing changes the shared curve, so every Look using it updates.
 */
import { addItem, newId, type CurveAsset, type Id } from '../../core';
import { cloneCurve } from '../../curves/presets';
import type { Curve1D } from '../../curves/curve1d';
import { useEditor } from '../state/editorStore';
import { editProperty } from '../state/edit';
import { docStore } from '../state/session';
import { CurveEditor } from './CurveEditor';

export function CurveRefEditor(p: { curveId: Id; onAssign(id: Id): void; owner: Id; presets?: Record<string, Curve1D>; fill?: boolean }) {
  useEditor((s) => s.revision);
  const curve = docStore.doc.curves.find((c) => c.id === p.curveId);
  if (!curve) {
    return (
      <button
        className="pd-btn"
        onClick={() => {
          const c: CurveAsset = { id: newId('crv'), name: 'Profile', ...cloneCurve(p.presets?.even ?? { keys: [[0, 1], [1, 1]] }) };
          docStore.beginGesture('New curve');
          docStore.execute(addItem('curves', c));
          p.onAssign(c.id);
          docStore.endGesture();
        }}
      >
        Create curve (even)
      </button>
    );
  }
  return (
    <CurveEditor
      value={curve}
      presets={p.presets}
      fill={p.fill}
      label={curve.name}
      onChange={(next, phase) => {
        if (phase === 'end') return editProperty(curve.id, 'keys', undefined, 'end');
        editProperty(curve.id, 'keys', next.keys, phase, 'Edit curve');
        if (next.interp !== curve.interp && phase !== 'change') editProperty(curve.id, 'interp', next.interp, 'commit');
      }}
    />
  );
}
