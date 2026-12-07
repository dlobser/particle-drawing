/**
 * Global keyboard: action shortcuts and tool shortcuts resolved through the workspace keymap
 * (app/keymap.ts: painter set in Draw, Maya set elsewhere, user overrides), Space for navigation.
 * When several commands share a key, an enabled action wins, then actions before tools.
 *
 * Space does two jobs: held while dragging it navigates (pan, Shift = rotate); tapped (pressed and
 * released without a drag) it runs whatever command is assigned to Space (Play / pause by default).
 */
import { actions, eventShortcut, normaliseShortcut } from '../actions';
import { actionContext, runAction } from '../shell/MenuBar';
import { navKeys } from '../shell/navigation';
import { useEditor } from '../state/editorStore';
import { tools } from '../tools';
import { actionShortcut, toolShortcut } from './keymap';
import { shownNow } from '../simple/simpleMode';

function typingInField(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

/** Is a key capture in progress (keymap editor)? Then the global keyboard stays out of the way. */
export const keyCapture = { active: false };

/** A Space tap longer than this (ms) was a hold (for navigation), not a command. */
const SPACE_TAP_MS = 500;

/** Run the action or tool assigned to a key combination. Returns whether the key is owned by a command. */
function runCombo(combo: string, alt: string | null): boolean {
  const ws = useEditor.getState().workspace;
  const matches = (s: string) => !!s && [combo, alt].includes(normaliseShortcut(s));
  // simple mode (editor/simple): shortcuts of hidden (dynamic) actions and tools do not fire
  const candidates = actions.all().filter((a) => (!a.workspaces || a.workspaces.includes(ws)) && matches(actionShortcut(a, ws)) && shownNow(a));
  const ctx = actionContext();
  const action = candidates.find((a) => !a.enabled || a.enabled(ctx)) ?? null;
  if (action) {
    runAction(action);
    return true;
  }
  const tool = tools.all().find((t) => (!t.workspaces || t.workspaces.includes(ws)) && matches(toolShortcut(t, ws)) && shownNow(t));
  if (tool) {
    useEditor.getState().setTool(tool.id);
    return true;
  }
  return candidates.length > 0; // a disabled action owns the key: do nothing else
}

export function installKeyboard(): () => void {
  let spaceDown: { at: number; combo: string } | null = null;
  const down = (e: KeyboardEvent) => {
    if (keyCapture.active || typingInField(e)) return;
    if (e.key === ' ') {
      if (!e.repeat) {
        navKeys.used = false;
        spaceDown = { at: performance.now(), combo: eventShortcut(e) };
      }
      navKeys.space = true;
      e.preventDefault();
      return;
    }
    const combo = eventShortcut(e);
    // Shifted symbols ("+", "{") also match without the Shift modifier.
    const alt = e.shiftKey && e.key.length === 1 && !/[a-z]/i.test(e.key) ? combo.replace('Shift+', '') : null;
    if (runCombo(combo, alt)) e.preventDefault();
  };
  const up = (e: KeyboardEvent) => {
    if (e.key !== ' ') return;
    navKeys.space = false;
    const tap = spaceDown;
    spaceDown = null;
    if (!tap || keyCapture.active || typingInField(e)) return;
    e.preventDefault(); // a focused button must not be clicked by the release
    if (!navKeys.used && performance.now() - tap.at < SPACE_TAP_MS) runCombo(tap.combo, null);
  };
  const blur = () => {
    navKeys.space = false;
    spaceDown = null;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}
