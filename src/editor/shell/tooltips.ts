/**
 * One tooltip for the whole editor, with the hotkey of the command behind a control as key caps.
 *
 * Controls keep writing `title="…"`. When the pointer rests on one, this layer takes the title over
 * (so the slow, plain browser tooltip never shows) and looks for the hotkey, in this order:
 *  1. the command the text was registered for with `tip(text, 'action:<id>' | 'tool:<id>')`
 *     (shell/tip.ts): the key it has now in the current workspace's keymap, user overrides included;
 *  2. a key typed at the end of the title, "Split at the playhead (S)": for keys a panel handles
 *     itself, which the keymap does not know;
 *  3. a title that is exactly the label of a command ("Play / pause").
 *
 * Without this layer (the Forge build) the titles are ordinary browser tooltips.
 */
import { actions } from '../actions/registry';
import { actionShortcut, toolShortcut } from '../app/keymap';
import { shownNow } from '../simple/simpleMode';
import { useEditor } from '../state/editorStore';
import type { WorkspaceId } from '../state/workspaces';
import { tools } from '../tools/registry';
import { tipCommand } from './tip';

// ------------------------------------------------------------------ what to show (pure)

const KEY = String.raw`(?:[A-Z0-9]|F\d{1,2}|Space|Tab|Enter|Return|Escape|Esc|Delete|Del|Backspace|Insert|Home|End|PageUp|PageDown|Left|Right|Up|Down|Arrow(?:Left|Right|Up|Down)|[\[\]\\,.;'\x60=\-+/?])`;
const SHORTCUT = new RegExp(String.raw`^(?:(?:Ctrl|Cmd|Alt|Shift)\+)*${KEY}$`);
const TRAILING = /^([\s\S]*\S)\s*\(([^()\s]+)\)\s*$/;

/** "Split at the playhead (S)" -> text and key. A last bracket that is not a key stays in the text. */
export function splitHotkey(title: string): { text: string; keys: string } {
  const m = TRAILING.exec(title);
  return m && SHORTCUT.test(m[2]) ? { text: m[1], keys: m[2] } : { text: title.trim(), keys: '' };
}

const CAPS: Record<string, string> = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  Left: '←', Right: '→', Up: '↑', Down: '↓',
  Escape: 'Esc', Delete: 'Del', Return: 'Enter',
};

/** "Alt+Shift+ArrowLeft" -> ["Alt", "Shift", "←"]; the "+" key itself survives ("Ctrl++"). */
export function keyCaps(shortcut: string): string[] {
  if (!shortcut) return [];
  const parts = shortcut.endsWith('+') ? [...shortcut.slice(0, -1).split('+').filter(Boolean), '+'] : shortcut.split('+');
  return parts.map((p) => CAPS[p] ?? p);
}

const here = (item: { workspaces?: WorkspaceId[] }, ws: WorkspaceId) => !item.workspaces || item.workspaces.includes(ws);

/** Label and current key of a command in a workspace ('' = no key there, or not available there). */
export function commandInfo(command: string, ws: WorkspaceId): { label: string; keys: string } | null {
  const i = command.indexOf(':');
  const id = command.slice(i + 1);
  if (command.slice(0, i) === 'tool') {
    const t = tools.get(id);
    return t ? { label: t.label, keys: here(t, ws) && shownNow(t) ? toolShortcut(t, ws) : '' } : null;
  }
  const a = actions.get(id);
  return a ? { label: a.label, keys: here(a, ws) && shownNow(a) ? actionShortcut(a, ws) : '' } : null;
}

const plain = (s: string) => s.replace(/(…|\.\.\.)$/, '').trim().toLowerCase();

/** Key of the command whose label is exactly this text (first one that has a key here). */
function labelKeys(text: string, ws: WorkspaceId): string {
  const want = plain(text);
  if (!want) return '';
  for (const a of actions.all()) {
    if (plain(a.label) !== want || !here(a, ws) || !shownNow(a)) continue;
    const k = actionShortcut(a, ws);
    if (k) return k;
  }
  for (const t of tools.all()) {
    if (plain(t.label) !== want || !here(t, ws) || !shownNow(t)) continue;
    const k = toolShortcut(t, ws);
    if (k) return k;
  }
  return '';
}

/** Text and hotkey to show for a control's title in a workspace. */
export function describeTip(title: string, ws: WorkspaceId): { text: string; keys: string } {
  const command = tipCommand(title);
  if (command) {
    const info = commandInfo(command, ws);
    if (info) return { text: title.trim() || info.label, keys: info.keys };
  }
  const typed = splitHotkey(title);
  return typed.keys ? typed : { text: typed.text, keys: labelKeys(typed.text, ws) };
}

// ------------------------------------------------------------------ the layer (DOM)

const HOSTS = '[title], [data-tip]';
const SHOW_MS = 450; // first tooltip
const NEXT_MS = 60; // moving on to a neighbour while one was just up
const WARM_MS = 600;
const GAP = 8;

export function installTooltips(): () => void {
  const box = document.createElement('div');
  box.className = 'pd-tip';
  box.setAttribute('role', 'tooltip');
  document.body.appendChild(box);

  let host: HTMLElement | null = null;
  let quiet: HTMLElement | null = null; // clicked or typed on: no tooltip until the pointer leaves it
  let timer = 0;
  let shown = false;
  let hiddenAt = -1e9;
  let px = 0;
  let py = 0;

  /** Move the title out of the browser's reach; keep it for assistive technology. */
  const adopt = (el: HTMLElement) => {
    const t = el.getAttribute('title');
    if (t === null) return;
    el.setAttribute('data-tip', t);
    el.removeAttribute('title');
    if (t && !el.hasAttribute('aria-label') && (!el.hasAttribute('aria-description') || el.hasAttribute('data-tip-described'))) {
      el.setAttribute('aria-description', t);
      el.setAttribute('data-tip-described', '');
    }
  };

  const hide = () => {
    window.clearTimeout(timer);
    if (shown) hiddenAt = performance.now();
    shown = false;
    box.removeAttribute('data-show');
  };

  const render = (el: HTMLElement): boolean => {
    const { text, keys } = describeTip(el.getAttribute('data-tip') ?? '', useEditor.getState().workspace);
    if (!text && !keys) return false;
    const label = document.createElement('span');
    label.className = 'pd-tip-text';
    label.textContent = text;
    box.replaceChildren(label);
    if (keys) {
      const caps = document.createElement('span');
      caps.className = 'pd-tip-keys';
      for (const c of keyCaps(keys)) {
        const k = document.createElement('kbd');
        k.textContent = c;
        caps.appendChild(k);
      }
      box.appendChild(caps);
    }
    return true;
  };

  const place = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let x: number;
    let y: number;
    if (r.width > 260 || r.height > 64) {
      // a whole row or area: by the pointer, like a browser tooltip
      x = px + 12;
      y = py + 18;
      if (y + h > window.innerHeight - 4) y = py - h - 10;
    } else if (el.closest('.pd-toolstrip')) {
      x = r.right + GAP;
      y = r.top + (r.height - h) / 2;
    } else {
      x = r.left + (r.width - w) / 2;
      y = r.bottom + GAP;
      if (y + h > window.innerHeight - 4) y = r.top - h - GAP;
    }
    box.style.left = `${Math.round(Math.max(4, Math.min(x, window.innerWidth - w - 4)))}px`;
    box.style.top = `${Math.round(Math.max(4, Math.min(y, window.innerHeight - h - 4)))}px`;
  };

  const show = () => {
    if (!host || !host.isConnected || !render(host)) return;
    place(host);
    shown = true;
    box.setAttribute('data-show', '');
  };

  // React writes `title` again when a control's text changes (Play / Pause): take it over again
  const watcher = new MutationObserver(() => {
    if (!host) return;
    adopt(host);
    if (shown) show();
  });

  const setHost = (el: HTMLElement | null) => {
    if (el === host) return;
    watcher.disconnect();
    const wasShown = shown;
    hide();
    host = el;
    if (el !== quiet) quiet = null;
    if (!el) return;
    adopt(el);
    watcher.observe(el, { attributes: true, attributeFilter: ['title'] });
    if (el === quiet) return;
    const warm = wasShown || performance.now() - hiddenAt < WARM_MS;
    timer = window.setTimeout(show, warm ? NEXT_MS : SHOW_MS);
  };

  const over = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    px = e.clientX;
    py = e.clientY;
    const t = e.target instanceof Element ? e.target.closest<HTMLElement>(HOSTS) : null;
    setHost(t);
  };
  const move = (e: PointerEvent) => {
    px = e.clientX;
    py = e.clientY;
  };
  const out = (e: PointerEvent) => {
    if (!e.relatedTarget) setHost(null); // left the window
  };
  const dismiss = () => {
    quiet = host;
    hide();
  };

  const opts = { capture: true, passive: true } as const;
  document.addEventListener('pointerover', over, opts);
  document.addEventListener('pointermove', move, opts);
  document.addEventListener('pointerout', out, opts);
  document.addEventListener('pointerdown', dismiss, opts);
  document.addEventListener('keydown', dismiss, opts);
  document.addEventListener('wheel', dismiss, opts);
  document.addEventListener('scroll', dismiss, opts);
  window.addEventListener('blur', dismiss);
  return () => {
    document.removeEventListener('pointerover', over, opts);
    document.removeEventListener('pointermove', move, opts);
    document.removeEventListener('pointerout', out, opts);
    document.removeEventListener('pointerdown', dismiss, opts);
    document.removeEventListener('keydown', dismiss, opts);
    document.removeEventListener('wheel', dismiss, opts);
    document.removeEventListener('scroll', dismiss, opts);
    window.removeEventListener('blur', dismiss);
    watcher.disconnect();
    window.clearTimeout(timer);
    box.remove();
  };
}
