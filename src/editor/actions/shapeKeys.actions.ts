/**
 * Shape keys (editor/shapekeys): Animate > Key shape (Alt+S in the Edit and Animate workspaces), Remove shape
 * keys; the same pair in the Stroke menu. Alt+K (Animate > Cycle tween / shape key type) cycles shape key types.
 */
import { findById, type Stroke } from '../../core';
import { shapeTrackFor } from '../../core/tween/shapeKeys';
import { keyShapeSelected, removeAllShapeKeys } from '../shapekeys/shapeKeys';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

const strokes = () => useEditor.getState().selection.filter((id) => !!findById<Stroke>(docStore.doc, id)?.curve);
const hasStrokes = () => strokes().length > 0;
const anyKeyed = () => strokes().some((id) => !!shapeTrackFor(docStore.doc, id));

registerActions([
  { id: 'shapeKeys.key', label: 'Key shape', menu: 'Animate', group: 'keys', order: 15, shortcut: 'Alt+S', workspaces: ['animate', 'edit'], enabled: hasStrokes, run: () => void keyShapeSelected() },
  { id: 'shapeKeys.removeAll', label: 'Remove shape keys', menu: 'Animate', group: 'keys', order: 16, enabled: anyKeyed, run: () => removeAllShapeKeys() },
  { id: 'shapeKeys.keyStroke', label: 'Key shape', menu: 'Stroke', group: 'tween', order: 58, enabled: hasStrokes, run: () => void keyShapeSelected() },
  { id: 'shapeKeys.removeStroke', label: 'Remove shape keys', menu: 'Stroke', group: 'tween', order: 59, enabled: anyKeyed, run: () => removeAllShapeKeys() },
]);
