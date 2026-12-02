/** Help window state and the entry points used by actions and the dock "?" buttons. */
import { create } from 'zustand';
import './help.css';

export interface HelpState {
  open: boolean;
  path: string;
  anchor: string;
  query: string;
  /** Bumped on every navigation so the page scrolls even when path/anchor repeat. */
  nav: number;
  back: { path: string; anchor: string }[];
}

export const useHelp = create<HelpState>()(() => ({ open: false, path: 'index.md', anchor: '', query: '', nav: 0, back: [] }));

let mounted = false;

/** Open the help window at a page (path relative to docs/help) and optional heading anchor. */
export function openHelp(path?: string, anchor = '') {
  if (!mounted) {
    mounted = true;
    void import('./mount').then((m) => m.mountHelpWindow());
  }
  useHelp.setState((s) => ({
    open: true,
    path: path ?? s.path,
    anchor: path ? anchor : s.anchor,
    query: path ? '' : s.query,
    nav: s.nav + 1,
    back: path && (path !== s.path || anchor !== s.anchor) && s.open ? [...s.back, { path: s.path, anchor: s.anchor }].slice(-50) : s.back,
  }));
}

export function closeHelp() {
  useHelp.setState({ open: false });
}

/** Context help for a panel: the panel's section of the generated panel reference. */
export function openPanelHelp(panelId: string) {
  openHelp('reference/panels.md', `panel-${panelId}`);
}
