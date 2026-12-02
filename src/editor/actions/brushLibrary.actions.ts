/**
 * Brush library commands (assignable in Edit > Preferences: Keymap): next / previous brush, slots 1-9 (the n-th
 * brush in the library's display order, Draw workspace), save current / from the selected stroke.
 */
import { libraryReady, saveCurrent, slotPreset, stepPreset } from '../brushlib/state';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

const BRUSH_WS: ('draw' | 'edit')[] = ['draw', 'edit'];

const selectedStroke = () => docStore.doc.strokes.find((s) => useEditor.getState().selection.includes(s.id));

async function quickSave(fromStroke?: string) {
  await libraryReady();
  const name = window.prompt(fromStroke ? 'Save brush from the selected stroke as' : 'Save current brush as', useEditor.getState().brush.name || 'Brush');
  if (!name?.trim()) return;
  await saveCurrent({ name: name.trim(), include: { color: !!fromStroke, symmetry: false, forces: false } }, fromStroke);
}

registerActions([
  { id: 'brushlib.next', label: 'Next library brush', menu: 'Stroke', group: 'brushlib', order: 90, shortcut: 'Alt+]', workspaces: BRUSH_WS, run: () => void stepPreset(1) },
  { id: 'brushlib.prev', label: 'Previous library brush', menu: 'Stroke', group: 'brushlib', order: 91, shortcut: 'Alt+[', workspaces: BRUSH_WS, run: () => void stepPreset(-1) },
  { id: 'brushlib.save', label: 'Save current brush to library…', menu: 'Stroke', group: 'brushlib', order: 92, workspaces: BRUSH_WS, run: () => void quickSave() },
  {
    id: 'brushlib.fromStroke', label: 'Save brush from selected stroke…', menu: 'Stroke', group: 'brushlib', order: 93, workspaces: BRUSH_WS,
    enabled: () => !!selectedStroke(), run: () => void quickSave(selectedStroke()?.id),
  },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
    id: `brushlib.slot${n}`, label: `Library brush ${n}`, shortcut: String(n), workspaces: ['draw' as const], run: () => void slotPreset(n),
  })),
]);
