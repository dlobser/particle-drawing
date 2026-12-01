/** Evaluated scene for the current document revision and frame (memoised; pure maths, no GPU). */
import { evaluateScene, type EvaluatedScene } from '../../engine/evaluate';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';

import { useKeys } from '../keys/keyStore';

let key = '';
let pendingRef: unknown = null;
let cached: EvaluatedScene | null = null;

export function currentScene(): EvaluatedScene {
  const k = `${docStore.revision}|${useEditor.getState().frame}`;
  const pending = useKeys.getState().pending;
  if (!cached || k !== key || pending !== pendingRef) {
    pendingRef = pending;
    cached = evaluateScene(docStore.doc, useEditor.getState().frame);
    key = k;
  }
  return cached;
}
