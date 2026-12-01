/** Global keyboard: action shortcuts (per workspace), tool shortcuts, Space for view navigation. */
import { actions, eventShortcut, normaliseShortcut } from '../actions';
import { runAction } from '../shell/MenuBar';
import { navKeys } from '../shell/navigation';
import { useEditor } from '../state/editorStore';
import { tools } from '../tools';

function typingInField(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

export function installKeyboard(): () => void {
  const down = (e: KeyboardEvent) => {
    if (typingInField(e)) return;
    if (e.key === ' ') {
      navKeys.space = true;
      e.preventDefault();
      return;
    }
    const ws = useEditor.getState().workspace;
    const combo = eventShortcut(e);
    // Shifted symbols ("+", "{") also match without the Shift modifier.
    const alt = e.shiftKey && e.key.length === 1 && !/[a-z]/i.test(e.key) ? combo.replace('Shift+', '') : null;
    const action = actions
      .all()
      .find((a) => a.shortcut && (!a.workspaces || a.workspaces.includes(ws)) && [combo, alt].includes(normaliseShortcut(a.shortcut)));
    if (action) {
      e.preventDefault();
      runAction(action);
      return;
    }
    const tool = tools.all().find((t) => t.shortcut && normaliseShortcut(t.shortcut) === combo && (!t.workspaces || t.workspaces.includes(ws)));
    if (tool) {
      e.preventDefault();
      useEditor.getState().setTool(tool.id);
    }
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
