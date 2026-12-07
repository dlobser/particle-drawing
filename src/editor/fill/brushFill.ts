/**
 * "Fill new brush strokes" (Fill panel option): every stroke the brush commits gets its own fill. A brush
 * hook notes the new stroke at pen-up; right after the brush's undo step the fill is added as a second
 * step (undo removes the fill first, then the stroke).
 */
import { registerBrushHook } from '../drawing/brushHooks';
import { docStore } from '../state/session';
import { fillStrokes, useFillPrefs } from './ops';

registerBrushHook({
  id: 'fill-new-strokes',
  finish(stroke) {
    if (!useFillPrefs.getState().fillNewStrokes) return;
    const id = stroke.id;
    queueMicrotask(() => {
      const s = docStore.doc.strokes.find((x) => x.id === id);
      if (s) fillStrokes([s], 'Fill new stroke', false);
    });
  },
});
