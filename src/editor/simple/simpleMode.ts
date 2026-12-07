/**
 * Simple mode in the editor (core/simpleMode.ts): the switch (one undoable command on
 * `settings.simpleMode`), a hook for React, and the one filter the shell applies to registrations
 * flagged `dynamic` (menus and shortcuts, panels, tools, Inspector / Look property groups).
 * Nothing is unregistered: the keymap editor, help search and the help inventory still list everything.
 */
import { setProperty, SETTINGS_ID } from '../../core';
import { isSimpleMode, shownInMode, SIMPLE_MODE_PATH, type DynamicFeature } from '../../core/simpleMode';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { tools } from '../tools/registry';

/** Is simple mode on in the open document? */
export const simpleModeOn = (): boolean => isSimpleMode(docStore.doc.settings);

/** React: simple mode of the open document (re-renders on document changes). */
export function useSimpleMode(): boolean {
  useEditor((s) => s.revision);
  return simpleModeOn();
}

/** Shown in the current mode? Unflagged registrations always are. */
export function shownNow(item: { dynamic?: DynamicFeature | null }, simple = simpleModeOn()): boolean {
  return shownInMode(item, simple);
}

/** Switch simple mode on / off: one undo step, saved with the file. */
export function toggleSimpleMode(on = !simpleModeOn()): void {
  docStore.execute(setProperty(SETTINGS_ID, SIMPLE_MODE_PATH, on, on ? 'Simple mode on' : 'Simple mode off'));
  useEditor.setState({ message: on ? 'Simple mode: dynamic features off (forces, effects, tweens...). Alt+M to switch back.' : 'Simple mode off: every feature is back.' });
}

/** The tool to fall back to when the active one is hidden. */
const FALLBACK_TOOL = 'brush';

/** Whenever the document says simple mode (toggle, undo, open a file), leave a hidden tool for the brush. */
function leaveHiddenTool() {
  if (!simpleModeOn()) return;
  const st = useEditor.getState();
  const t = tools.get(st.toolId);
  if (t && !shownNow(t, true) && tools.has(FALLBACK_TOOL)) st.setTool(FALLBACK_TOOL);
}
docStore.subscribe(leaveHiddenTool);
