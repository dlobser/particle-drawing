/**
 * Global keyboard: action shortcuts and tool shortcuts resolved through the workspace keymap
 * (app/keymap.ts: painter set in Draw, Maya set elsewhere, user overrides), Space for navigation.
 * When several commands share a key, an enabled action wins, then actions before tools.
 */
import { actions, eventShortcut, normaliseShortcut } from '../actions';
import { actionContext, runAction } from '../shell/MenuBar';
import { navKeys } from '../shell/navigation';
import { useEditor } from '../state/editorStore';
import { tools } from '../tools';
import { actionShortcut, toolShortcut } from './keymap';

function typingInField(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

/** Is a key capture in progress (keymap editor)? Then the global keyboard stays out of the way. */
export const keyCapture = { active: false };

export function installKeyboard(): () => void {
  const down = (e: KeyboardEvent) => {
    if (keyCapture.active || typingInField(e)) return;
    if (e.key === ' ') {
      navKeys.space = true;
      e.preventDefault();
      return;
    }
    const ws = useEditor.getState().workspace;
    const combo = eventShortcut(e);
    // Shifted symbols ("+", "{") also match without the Shift modifier.
    const alt = e.shiftKey && e.key.length === 1 && !/[a-z]/i.test(e.key) ? combo.replace('Shift+', '') : null;
    const matches = (s: string) => !!s && [combo, alt].includes(normaliseShortcut(s));
    const candidates = actions.all().filter((a) => (!a.workspaces || a.workspaces.includes(ws)) && matches(actionShortcut(a, ws)));
    const ctx = actionContext();
    const action = candidates.find((a) => !a.enabled || a.enabled(ctx)) ?? null;
    if (action) {
      e.preventDefault();
      runAction(action);
      return;
    }
    const tool = tools.all().find((t) => (!t.workspaces || t.workspaces.includes(ws)) && matches(toolShortcut(t, ws)));
    if (tool) {
      e.preventDefault();
      useEditor.getState().setTool(tool.id);
      return;
    }
    if (candidates.length) e.preventDefault(); // a disabled action owns the key: do nothing else
  };
  const up = (e: KeyboardEvent) => {
    if (e.key === ' ') navKeys.space = false;
  };
  const blur = () => (navKeys.space = false);
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}
