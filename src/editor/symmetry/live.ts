/**
 * Live symmetry: while the toggle is on, every stroke the brush adds gets the current stack. The
 * stack is set inside the brush's own gesture, so drawing + symmetry is one undo step.
 */
import { mat4 } from 'gl-matrix';
import { clone, type Stroke } from '../../core';
import { setLiveCopiesProvider } from '../../engine/engine';
import { symmetryCopies } from '../../engine/modifiers/symmetry.mod';
import { docStore } from '../state/session';
import { useSymmetryUi } from './state';
import { setFieldOn } from '../edit/commands';

let applying = false;

/**
 * Copies under the pen while drawing: the engine asks for extra instances of the live stroke every
 * frame, computed exactly like the committed stroke's copies (same stack, same frames), so the copies
 * appear with no latency and do not jump at pen-up.
 */
setLiveCopiesProvider((scene, model) => {
  const ui = useSymmetryUi.getState();
  if (!ui.live || !ui.stack.length) return [];
  return symmetryCopies(ui.stack, model, model as mat4, (id) => scene.worldMatrices.get(id));
});

docStore.subscribe((c) => {
  if (applying || c.source !== 'do' || !c.structural) return;
  const ui = useSymmetryUi.getState();
  if (!ui.live || !ui.stack.length || !docStore.history.inGesture) return;
  // only pen strokes (brush, smear): not strokes made by edits such as Make real or Cut
  if (c.label && !/draw|smear|paint/i.test(c.label)) return;
  const ids = [...c.ids].filter((id) => {
    const s = docStore.doc.strokes.find((x) => x.id === id) as Stroke | undefined;
    return s && s.symmetry === undefined && s.kind !== 'smear-source';
  });
  if (!ids.length) return;
  applying = true;
  try {
    docStore.execute(setFieldOn(ids, 'symmetry', clone(ui.stack), 'Live symmetry'));
  } finally {
    applying = false;
  }
});
