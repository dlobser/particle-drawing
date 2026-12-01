/**
 * Keymaps scoped per workspace (spec "tvpaint" > Keyboard and pen conventions): the Draw workspace
 * uses the painter set, Edit / Animate / Render use the Maya set, because some keys are wanted for
 * different things (R = rotate view for painters, scale tool for Maya users; A = frame all).
 *
 * Every action and tool is a command (`action:<id>`, `tool:<id>`). Its key in a set is, in order:
 * the user's override (Preferences > Keymap, localStorage), the set's preset below, the shortcut
 * the action/tool registered. '' means "no key". Conflicts (two commands on one key that can both be
 * active in a workspace of the set) are reported to the editor; at run time an action whose
 * `enabled()` is true wins, then actions before tools.
 */
import { create } from 'zustand';
import { actions, normaliseShortcut, type ActionDef } from '../actions';
import type { WorkspaceId } from '../state/workspaces';
import { tools } from '../tools';
import type { ToolDef } from '../tools/registry';

export type KeymapSet = 'painter' | 'maya';
export const KEYMAP_SETS: { id: KeymapSet; label: string; workspaces: WorkspaceId[] }[] = [
  { id: 'painter', label: 'Painter (Draw)', workspaces: ['draw'] },
  { id: 'maya', label: 'Maya (Edit, Animate, Render)', workspaces: ['edit', 'animate', 'render'] },
];

export const setForWorkspace = (ws: WorkspaceId): KeymapSet => (ws === 'draw' ? 'painter' : 'maya');

/** Built-in differences from the registered shortcuts, per set. */
export const PRESETS: Record<KeymapSet, Record<string, string>> = {
  painter: {
    'tool:rotate-view': 'R', // R drag rotates the view (painter); Shift+R resets it
    'action:view.resetRotation': 'Shift+R',
    'tool:scale': '',
    'action:view.flip': 'H',
    'tool:hand': '', // Space drag pans
    'action:view.frameAll': 'A',
    'tool:edit': 'T',
    'action:frames.prevDrawing': 'ArrowUp', // the flip
    'action:frames.nextDrawing': 'ArrowDown',
  },
  maya: {
    'action:view.frameAll': 'A', // Maya: A frames everything, F the selection
    'tool:edit': 'T',
  },
};

export interface Command {
  id: string;
  kind: 'action' | 'tool';
  label: string;
  /** Registered shortcut. */
  base: string;
  workspaces?: WorkspaceId[];
  menu?: string;
}

export function allCommands(): Command[] {
  const out: Command[] = [];
  for (const a of actions.all()) out.push({ id: `action:${a.id}`, kind: 'action', label: a.label, base: a.shortcut ?? '', workspaces: a.workspaces, menu: a.menu });
  for (const t of tools.all()) out.push({ id: `tool:${t.id}`, kind: 'tool', label: `${t.label} tool`, base: t.shortcut ?? '', workspaces: t.workspaces });
  return out;
}

export type Overrides = Record<KeymapSet, Record<string, string>>;
const KEY = 'pd.keymap.v1';

function load(): Overrides {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Overrides>;
    return { painter: o.painter ?? {}, maya: o.maya ?? {} };
  } catch {
    return { painter: {}, maya: {} };
  }
}

export const useKeymap = create<{ overrides: Overrides }>()(() => ({
  overrides: typeof localStorage !== 'undefined' ? load() : { painter: {}, maya: {} },
}));

function save(o: Overrides) {
  useKeymap.setState({ overrides: o });
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {
    /* storage blocked */
  }
}

/** Key of a command in a set ('' = none). Pure given overrides. */
export function shortcutIn(set: KeymapSet, c: Pick<Command, 'id' | 'base'>, overrides: Overrides = useKeymap.getState().overrides): string {
  const o = overrides[set]?.[c.id];
  if (o !== undefined) return o;
  const p = PRESETS[set][c.id];
  if (p !== undefined) return p;
  return c.base;
}

export function setOverride(set: KeymapSet, id: string, shortcut: string | undefined) {
  const o = useKeymap.getState().overrides;
  const next: Overrides = { painter: { ...o.painter }, maya: { ...o.maya } };
  if (shortcut === undefined) delete next[set][id];
  else next[set][id] = shortcut;
  save(next);
}

export function resetKeymap(set?: KeymapSet) {
  const o = useKeymap.getState().overrides;
  save(set ? { ...o, [set]: {} } : { painter: {}, maya: {} });
}

const activeIn = (c: Pick<Command, 'workspaces'>, set: KeymapSet) =>
  KEYMAP_SETS.find((s) => s.id === set)!.workspaces.some((w) => !c.workspaces || c.workspaces.includes(w));

/** Commands sharing a key with another command in the same set (both active in one of its workspaces). */
export function findConflicts(set: KeymapSet, commands: Command[], overrides: Overrides = useKeymap.getState().overrides): Map<string, string[]> {
  const byKey = new Map<string, Command[]>();
  for (const c of commands) {
    const k = shortcutIn(set, c, overrides);
    if (!k || !activeIn(c, set)) continue;
    const n = normaliseShortcut(k);
    if (!byKey.has(n)) byKey.set(n, []);
    byKey.get(n)!.push(c);
  }
  const out = new Map<string, string[]>();
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    for (const c of list) {
      const others = list.filter((x) => x !== c && overlap(x, c, set));
      if (others.length) out.set(c.id, others.map((x) => x.label));
    }
  }
  return out;
}

const overlap = (a: Pick<Command, 'workspaces'>, b: Pick<Command, 'workspaces'>, set: KeymapSet) =>
  KEYMAP_SETS.find((s) => s.id === set)!.workspaces.some((w) => (!a.workspaces || a.workspaces.includes(w)) && (!b.workspaces || b.workspaces.includes(w)));

/** Effective shortcut of an action / tool in a workspace (for menus and tooltips). */
export function actionShortcut(a: ActionDef, ws: WorkspaceId): string {
  return shortcutIn(setForWorkspace(ws), { id: `action:${a.id}`, base: a.shortcut ?? '' });
}
export function toolShortcut(t: ToolDef, ws: WorkspaceId): string {
  return shortcutIn(setForWorkspace(ws), { id: `tool:${t.id}`, base: t.shortcut ?? '' });
}
