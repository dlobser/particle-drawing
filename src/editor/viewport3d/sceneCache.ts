/** Evaluated scene for the current document revision and frame (memoised; pure maths, no GPU). */
import { evaluateScene, type EvaluatedScene } from '../../engine/evaluate';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';

let key = '';
let cached: EvaluatedScene | null = null;

export function currentScene(): EvaluatedScene {
  const k = `${docStore.revision}|${useEditor.getState().frame}`;
  if (!cached || k !== key) {
    cached = evaluateScene(docStore.doc, useEditor.getState().frame);
    key = k;
  }
  return cached;
}
