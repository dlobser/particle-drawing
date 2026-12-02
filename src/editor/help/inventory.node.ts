/**
 * Help inventory (Node only: used by scripts/help-inventory.mjs and the help docs test, never bundled).
 *
 * Builds the real list of menus, actions, shortcuts per workspace keymap, tools, panels (with the
 * labels and tooltips found in their source) and registered properties, straight from the registries
 * and the editor source. The help reference pages are generated from it and every [[...]] reference
 * in docs/help is validated against it, so the documentation cannot silently drift from the app.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { actions } from '../actions';
import { allProperties } from '../../core/properties';
import { panels } from '../panels';
import { tools } from '../tools';
import { KEYMAP_SETS, PRESETS, shortcutIn, type KeymapSet, type Overrides } from '../app/keymap';
import { WORKSPACES, type WorkspaceId } from '../state/workspaces';

const NO_OVERRIDES: Overrides = { painter: {}, maya: {} };
export const MENU_ORDER = ['File', 'Edit', 'View', 'Stroke', 'Animate', 'Render', 'Help'];

export interface InvAction {
  id: string;
  label: string;
  menu?: string;
  group?: string;
  /** Effective key in the painter set (Draw) and the Maya set (Edit / Animate / Render); '' = none. */
  keys: Record<KeymapSet, string>;
  workspaces?: WorkspaceId[];
  submenu: boolean;
}
export interface InvTool {
  id: string;
  label: string;
  icon: string;
  keys: Record<KeymapSet, string>;
  workspaces?: WorkspaceId[];
}
export interface InvControl {
  label: string;
  tooltip?: string;
}
export interface InvPanel {
  id: string;
  title: string;
  area: string;
  workspaces?: WorkspaceId[];
  file: string;
  /** Source files whose UI strings belong to this panel (panel file + editor files it imports). */
  sources: string[];
  /** Labelled controls found in the source (label + tooltip when written next to it). */
  controls: InvControl[];
  /** Every UI-looking string literal / JSX text in the panel's sources (for validation). */
  strings: string[];
}
export interface InvProperty {
  owner: string;
  path: string;
  label: string;
  type: string;
  default: unknown;
  min?: number;
  max?: number;
  softMin?: number;
  softMax?: number;
  step?: number;
  unit?: string;
  options?: { value: string; label: string }[];
  keyable: boolean;
  group?: string;
  description?: string;
}
export interface Inventory {
  note: string;
  workspaces: { id: WorkspaceId; label: string; keymap: KeymapSet }[];
  keymapSets: { id: KeymapSet; label: string; workspaces: WorkspaceId[] }[];
  menus: { name: string; items: InvAction[] }[];
  /** Actions with a key but no menu entry. */
  shortcutOnly: InvAction[];
  tools: InvTool[];
  panels: InvPanel[];
  properties: InvProperty[];
  /** Every UI-looking string in src/editor (for [[ui:...]] references to things outside panels). */
  uiStrings: string[];
}

const keysOf = (id: string, base: string | undefined): Record<KeymapSet, string> => ({
  painter: shortcutIn('painter', { id, base: base ?? '' }, NO_OVERRIDES),
  maya: shortcutIn('maya', { id, base: base ?? '' }, NO_OVERRIDES),
});

// ---------- source scanning ----------

const ANY_STRING = /(['"`])((?:(?!\1)[^\\\n]|\\.)*?)\1/g;
const JSX_TEXT = /[>}]\s*([^\s<>{}][^<>{}\n]*?)\s*(?=[<{])/g;
/** JSX-text matches that are really code between braces (`} else {`, `function f(a) {`, `x = y;`). */
const CODE_LIKE = /[;=]|=>|&&|\|\||\(\s*\)|\)\s*[:{]\s*$|[a-zA-Z_]\(|^[a-z_.]+$|\b(else|return|const|let|function|export|interface|class|import|catch|async|await)\b|\b(if|for|while) \(/;

function looksLikeUi(s: string): boolean {
  if (!s || s.length > 120 || s.length < 1) return false;
  if (s.includes('${')) return false;
  if (/^[a-z0-9_.\-/:]+$/.test(s) && !/\s/.test(s) && s.length > 1 && /[._/:-]/.test(s)) return false; // ids, paths
  if (/^(pd-|--)/.test(s)) return false;
  return /[A-Za-z0-9+−♪ƒ≋]/.test(s);
}

const unescape = (s: string) => s.replace(/\\(['"`\\])/g, '$1').replace(/\\u2026/g, '…');

/** UI-looking strings in a source text: string literals and JSX text. */
export function uiStringsOf(src: string): string[] {
  const out = new Set<string>();
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
  for (const m of noComments.matchAll(ANY_STRING)) {
    const s = unescape(m[2]).trim();
    if (looksLikeUi(s)) out.add(s);
    // template literals: keep the static pieces too ("Wet radius ${x}" -> "Wet radius")
    if (m[1] === '`') for (const part of m[2].split(/\$\{[^}]*\}/)) if (looksLikeUi(part.trim()) && !part.includes('${')) out.add(part.trim());
  }
  for (const m of noComments.matchAll(JSX_TEXT)) {
    const s = m[1].trim();
    if (looksLikeUi(s) && !CODE_LIKE.test(s)) out.add(s);
  }
  return [...out];
}

/** label / tooltip pairs written in one JSX tag or object literal. */
export function controlsOf(src: string): InvControl[] {
  const out: InvControl[] = [];
  const seen = new Set<string>();
  // tags: <X label="a" ... title="b">  (attributes may span lines)
  for (const m of src.matchAll(/<[A-Z][A-Za-z.]*\b([^<>]*?)\/?>/g)) {
    const attrs = m[1];
    const label = /\blabel\s*=\s*\{?\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*?)\1/.exec(attrs)?.[2];
    if (!label || label.includes('${')) continue;
    const tooltip = /\btitle\s*=\s*\{?\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*?)\1/.exec(attrs)?.[2];
    const key = `${label}|${tooltip ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: unescape(label), ...(tooltip && !tooltip.includes('${') ? { tooltip: unescape(tooltip) } : {}) });
  }
  // buttons: <Btn ... title="b">Text</Btn>, <button title="b">Text</button>
  for (const m of src.matchAll(/<(Btn|button)\b([^<>]*?)>\s*([A-Za-z][^<>{}\n]*?)\s*<\/\1>/g)) {
    const label = m[3].trim();
    const tooltip = /\btitle\s*=\s*\{?\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*?)\1/.exec(m[2])?.[2];
    const key = `${label}|${tooltip ?? ''}`;
    if (seen.has(key) || !looksLikeUi(label)) continue;
    seen.add(key);
    out.push({ label, ...(tooltip && !tooltip.includes('${') ? { tooltip: unescape(tooltip) } : {}) });
  }
  return out;
}

function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const c of [base, `${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')]) {
    try {
      if (statSync(c).isFile()) return c;
    } catch {
      /* next */
    }
  }
  return null;
}

/** The panel file plus editor files it imports (depth-limited; skips registries, state and shared index modules). */
function panelSources(root: string, file: string, depth = 3): string[] {
  const editor = join(root, 'src', 'editor');
  const seen = new Set<string>();
  const walk = (f: string, d: number) => {
    if (seen.has(f)) return;
    seen.add(f);
    if (d === 0) return;
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/^\s*import\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]/gm)) {
      const r = resolveImport(f, m[1]);
      if (!r || !r.startsWith(editor)) continue;
      const rel = relative(editor, r).replace(/\\/g, '/');
      if (/(^|\/)(index|registry)\.tsx?$/.test(rel) || rel.startsWith('state/') || rel.startsWith('app/') || /\.(actions|tool)\.ts$/.test(rel)) continue;
      walk(r, d - 1);
    }
  };
  walk(file, depth);
  return [...seen];
}

function listFiles(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) listFiles(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n) && !/\.node\.ts$/.test(n)) out.push(p);
  }
  return out;
}

// ---------- build ----------

export function buildInventory(root: string): Inventory {
  const rel = (p: string) => relative(root, p).replace(/\\/g, '/');
  const all = actions.all();
  const toInv = (a: (typeof all)[number]): InvAction => ({
    id: a.id,
    label: a.label,
    ...(a.menu ? { menu: a.menu } : {}),
    ...(a.group ? { group: a.group } : {}),
    keys: keysOf(`action:${a.id}`, a.shortcut),
    ...(a.workspaces ? { workspaces: a.workspaces } : {}),
    submenu: !!a.submenu,
  });
  // same order as the menu bar (MenuBar.tsx: known menus first, others after Help in order of appearance)
  const rank = (m: string) => {
    const i = MENU_ORDER.indexOf(m);
    return i < 0 ? 50 : i;
  };
  const menuNames = [...new Set(all.filter((a) => a.menu).map((a) => a.menu!))].sort((a, b) => rank(a) - rank(b));
  const menus = menuNames.map((name) => ({ name, items: all.filter((a) => a.menu === name).map(toInv) }));
  const shortcutOnly = all.filter((a) => !a.menu).map(toInv);

  const toolList: InvTool[] = tools.all().map((t) => ({
    id: t.id,
    label: t.label,
    icon: t.icon,
    keys: keysOf(`tool:${t.id}`, t.shortcut),
    ...(t.workspaces ? { workspaces: t.workspaces } : {}),
  }));

  // panel id -> file
  const panelDir = join(root, 'src', 'editor', 'panels');
  const panelFile = new Map<string, string>();
  for (const n of readdirSync(panelDir).filter((n) => n.endsWith('.panel.tsx'))) {
    const src = readFileSync(join(panelDir, n), 'utf8');
    for (const m of src.matchAll(/registerPanel\(\s*\{[^]*?\bid:\s*['"]([^'"]+)['"]/g)) panelFile.set(m[1], join(panelDir, n));
  }
  const panelList: InvPanel[] = panels.all().map((p) => {
    const file = panelFile.get(p.id);
    const sources = file ? panelSources(root, file) : [];
    const strings = new Set<string>();
    const controls: InvControl[] = [];
    const seen = new Set<string>();
    for (const s of sources) {
      const src = readFileSync(s, 'utf8');
      for (const x of uiStringsOf(src)) strings.add(x);
      for (const c of controlsOf(src)) {
        const k = `${c.label}|${c.tooltip ?? ''}`;
        if (!seen.has(k)) {
          seen.add(k);
          controls.push(c);
        }
      }
    }
    return {
      id: p.id,
      title: p.title,
      area: p.area,
      ...(p.workspaces ? { workspaces: p.workspaces } : {}),
      file: file ? rel(file) : '',
      sources: sources.map(rel),
      controls,
      strings: [...strings].sort(),
    };
  });

  const properties: InvProperty[] = allProperties().map((p) => {
    const o: InvProperty = { owner: p.owner, path: p.path, label: p.label, type: p.type, default: p.default, keyable: p.keyable };
    for (const k of ['min', 'max', 'softMin', 'softMax', 'step', 'unit', 'options', 'group', 'description'] as const) {
      if (p[k] !== undefined) (o as unknown as Record<string, unknown>)[k] = p[k];
    }
    return o;
  });

  const ui = new Set<string>();
  for (const f of [...listFiles(join(root, 'src', 'editor')), ...listFiles(join(root, 'src', 'io'))]) {
    if (f.includes(`${join('src', 'editor', 'help')}`)) continue;
    for (const s of uiStringsOf(readFileSync(f, 'utf8'))) ui.add(s);
  }

  return {
    note: 'Generated by `npm run help:inventory` (scripts/help-inventory.mjs) from the app registries and editor source. Do not edit by hand.',
    workspaces: WORKSPACES.map((w) => ({ ...w, keymap: KEYMAP_SETS.find((s) => s.workspaces.includes(w.id))!.id })),
    keymapSets: KEYMAP_SETS,
    menus,
    shortcutOnly,
    tools: toolList,
    panels: panelList,
    properties,
    uiStrings: [...ui].sort(),
  };
}

export { PRESETS };
