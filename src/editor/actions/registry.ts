/**
 * Actions: menu items, commands and keyboard shortcuts. Each src/editor/actions/*.actions.ts
 * registers some. The menu bar groups them by `menu`; shortcuts are matched globally (ignored while
 * typing in inputs) for the current workspace.
 */
import { createRegistry } from '../../core/registry';
import type { DocStore } from '../../core/store';
import type { DynamicFeature } from '../../core/simpleMode';
import type { Engine } from '../../engine';
import type { WorkspaceId } from '../state/workspaces';

export interface ActionContext {
  store: DocStore;
  engine: Engine | null;
  workspace: WorkspaceId;
}

export interface ActionDef {
  id: string;
  label: string;
  /** Top menu name ("File", "Edit", "View", ...). Omit for shortcut-only actions. */
  menu?: string;
  /** Items with different groups in a menu are separated by a divider. */
  group?: string;
  order?: number;
  /** e.g. "Ctrl+Z", "Ctrl+Shift+Z", "Delete", "[" . Ctrl also matches Cmd on macOS. */
  shortcut?: string;
  /** Workspaces where the action (and its shortcut) is available (default all). */
  workspaces?: WorkspaceId[];
  enabled?(ctx: ActionContext): boolean;
  /** Menu items only: show a check mark when true (toggles such as View > Simple mode). */
  checked?(ctx: ActionContext): boolean;
  /**
   * Belongs to a dynamic feature (core/simpleMode.ts): in simple mode the item is not in the menus and
   * its shortcut does not fire. Unflagged actions are always shown.
   */
  dynamic?: DynamicFeature;
  run(ctx: ActionContext): void | Promise<void>;
  /** Menu items only: a submenu ("Assign Look >"), listed when the item is hovered; `run` is then unused. */
  submenu?(ctx: ActionContext): SubmenuItem[];
}

export interface SubmenuItem {
  id: string;
  label: string;
  checked?: boolean;
  disabled?: boolean;
  /** Small colour swatch before the label. */
  swatch?: string;
  run(): void;
}

export const actions = createRegistry<ActionDef>('action');

export function registerActions(defs: ActionDef[]): void {
  for (const d of defs) actions.register(d);
}

/** Normalised shortcut string for a keyboard event, e.g. "Ctrl+Shift+Z". */
export function eventShortcut(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  let key = e.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  if (!['Control', 'Shift', 'Alt', 'Meta'].includes(key)) parts.push(key);
  return parts.join('+');
}

export function normaliseShortcut(s: string): string {
  const parts = s.split('+').map((p) => p.trim());
  const key = parts.pop() ?? '';
  const mods = ['Ctrl', 'Alt', 'Shift'].filter((m) => parts.some((p) => p.toLowerCase() === m.toLowerCase() || (m === 'Ctrl' && /^(cmd|meta)$/i.test(p))));
  return [...mods, key.length === 1 ? key.toUpperCase() : key].join('+');
}
