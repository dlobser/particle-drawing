/**
 * The help docs' lightweight reference syntax (docs/help/**.md), shared by the Help panel, the
 * one-file build (scripts/help-build.mjs) and the validation test (helpDocs.test.ts).
 *
 *   [[menu:File > Save As…]]        a menu item (label exactly as in the menu; "..." and "…" are equal)
 *   [[menu:Stroke > Assign Look]]   a submenu host (its dynamic entries are not checked)
 *   [[tool:Brush]]                  a tool, by its label (or the part before " (") or its id
 *   [[key:Ctrl+Z]]                  a key bound to some command in at least one keymap
 *   [[key:R@painter]]               ... in the painter keymap (Draw); @maya = Edit / Animate / Render
 *   [[key:Alt+BracketRight]]        BracketLeft / BracketRight stand for [ and ]
 *   [[panel:Brush]]                 a panel (tab title)
 *   [[panel:Brush > Wet radius]]    a control label shown in that panel (its source or its properties)
 *   [[prop:Wet radius]]             a registered property label
 *   [[ui:Cache]]                    any other text shown somewhere in the editor (status strip, dialogs)
 *   [[ws:Draw]]                     a workspace
 *
 * Readers see plain text: **File > Save As…**, `Ctrl+Z`, **Brush**. References inside code spans and
 * fenced code blocks are left alone.
 */

export type RefKind = 'menu' | 'tool' | 'key' | 'panel' | 'prop' | 'ui' | 'ws';
export const REF_KINDS: RefKind[] = ['menu', 'tool', 'key', 'panel', 'prop', 'ui', 'ws'];

export interface Ref {
  kind: RefKind;
  body: string;
  /** Character offset in the source. */
  index: number;
  raw: string;
}

/** The subset of the inventory needed to validate references (see inventory.node.ts). */
export interface RefIndex {
  workspaces: { id: string; label: string }[];
  menus: { name: string; items: { id: string; label: string; keys: Record<string, string> }[] }[];
  shortcutOnly: { id: string; label: string; keys: Record<string, string> }[];
  tools: { id: string; label: string; keys: Record<string, string> }[];
  panels: { id: string; title: string; strings: string[]; controls: { label: string }[] }[];
  properties: { label: string; owner: string; options?: { label: string }[] }[];
  uiStrings: string[];
}

const REF_RE = /\[\[(menu|tool|key|panel|prop|ui|ws):([^\]\n]+?)\]\]/g;

/** Blank out fenced code blocks and inline code so references inside them are ignored (keeps offsets). */
export function maskCode(md: string): string {
  return md
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/`[^`\n]+`/g, (m) => ' '.repeat(m.length));
}

export function findRefs(md: string): Ref[] {
  const masked = maskCode(md);
  const out: Ref[] = [];
  for (const m of masked.matchAll(REF_RE)) out.push({ kind: m[1] as RefKind, body: m[2].trim(), index: m.index!, raw: m[0] });
  return out;
}

/** How a reference reads in plain Markdown. */
export function refText(kind: RefKind, body: string): string {
  if (kind === 'key') return `\`${keyAlias(body.replace(/@(painter|maya)$/, ''))}\``;
  return `**${body}**`;
}

/** Replace every reference with its plain-Markdown reading. */
export function renderRefs(md: string): string {
  const masked = maskCode(md);
  let out = '';
  let last = 0;
  for (const m of masked.matchAll(REF_RE)) {
    out += md.slice(last, m.index!) + refText(m[1] as RefKind, m[2].trim());
    last = m.index! + m[0].length;
  }
  return out + md.slice(last);
}

// ---------- validation ----------

const norm = (s: string) =>
  s
    .replace(/\.\.\./g, '…')
    .replace(/\s+/g, ' ')
    .replace(/[\s:]+$/, '')
    .trim();

/** "BracketLeft" / "BracketRight" stand for [ and ] (a ] cannot be written inside [[...]]). */
const keyAlias = (s: string) => s.replace(/BracketLeft/g, '[').replace(/BracketRight/g, ']');

export function normKey(s: string): string {
  s = keyAlias(s);
  const parts = s.split('+').map((p) => p.trim()).filter(Boolean);
  const key = parts.pop() ?? '';
  const mods = ['Ctrl', 'Alt', 'Shift'].filter((m) => parts.some((p) => p.toLowerCase() === m.toLowerCase() || (m === 'Ctrl' && /^(cmd|meta)$/i.test(p))));
  return [...mods, key.length === 1 ? key.toUpperCase() : key].join('+');
}

const toolNames = (t: { id: string; label: string }) => [t.id, t.label, t.label.replace(/\s*\(.*$/, '')].map(norm);

/** Returns an error message, or null when the reference matches the app. */
export function checkRef(ref: Pick<Ref, 'kind' | 'body'>, inv: RefIndex): string | null {
  const body = ref.body;
  switch (ref.kind) {
    case 'ws':
      return inv.workspaces.some((w) => w.label === body) ? null : `no workspace "${body}"`;
    case 'menu': {
      const [menu, ...rest] = body.split(/\s+>\s+/);
      const m = inv.menus.find((x) => x.name === menu.trim());
      if (!m) return `no menu "${menu}"`;
      if (!rest.length) return null;
      const item = norm(rest[0].replace(/\s*>$/, ''));
      if (!m.items.some((a) => norm(a.label) === item || norm(a.label.replace(/\s*\(.*$/, '')) === item)) return `no item "${rest[0]}" in menu ${menu}`;
      return null;
    }
    case 'tool':
      return inv.tools.some((t) => toolNames(t).includes(norm(body))) ? null : `no tool "${body}"`;
    case 'key': {
      const [k, set] = body.split('@');
      const want = normKey(k);
      const sets = set ? [set] : ['painter', 'maya'];
      const all = [...inv.menus.flatMap((m) => m.items), ...inv.shortcutOnly, ...inv.tools];
      const hit = all.some((c) => sets.some((s) => c.keys[s] && normKey(c.keys[s]) === want));
      return hit ? null : `key "${k}" is not bound${set ? ` in the ${set} keymap` : ''}`;
    }
    case 'panel': {
      const [title, ...rest] = body.split(/\s+>\s+/);
      const p = inv.panels.find((x) => x.title === title.trim());
      if (!p) return `no panel "${title}"`;
      if (!rest.length) return null;
      const label = norm(rest.join(' > '));
      const inPanel = p.strings.some((s) => norm(s) === label) || p.controls.some((c) => norm(c.label) === label);
      const asProp = inv.properties.some((q) => norm(q.label) === label || q.options?.some((o) => norm(o.label) === label));
      return inPanel || asProp ? null : `no control "${rest.join(' > ')}" in panel ${title}`;
    }
    case 'prop':
      return inv.properties.some((q) => norm(q.label) === norm(body)) ? null : `no property labelled "${body}"`;
    case 'ui': {
      const b = norm(body);
      const hit = inv.uiStrings.some((s) => norm(s) === b) || inv.panels.some((p) => p.strings.some((s) => norm(s) === b)) ||
        inv.properties.some((q) => norm(q.label) === b || q.options?.some((o) => norm(o.label) === b));
      return hit ? null : `no UI text "${body}"`;
    }
  }
  return `unknown reference kind ${ref.kind as string}`;
}

// ---------- headings and links ----------

/** GitHub-style heading slug. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/\[\[(?:menu|tool|key|panel|prop|ui|ws):([^\]]+)\]\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** Anchors defined in a page: heading slugs (deduplicated GitHub-style) and explicit <a id="..."> tags. */
export function anchorsOf(md: string): string[] {
  const masked = md.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (const m of masked.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = slugify(m[1]);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push(n ? `${base}-${n}` : base);
  }
  for (const m of masked.matchAll(/<a\s+id="([^"]+)"/g)) out.push(m[1]);
  return out;
}

/** Relative Markdown links [text](path#anchor) (external links and images excluded). */
export function linksOf(md: string): { text: string; href: string; index: number }[] {
  const masked = maskCode(md);
  const out: { text: string; href: string; index: number }[] = [];
  for (const m of masked.matchAll(/(?<!!)\[([^\]\n]+)\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/i.test(m[2])) continue;
    out.push({ text: m[1], href: m[2], index: m.index! });
  }
  return out;
}

/** Resolve a link from a doc path ("tutorials/x.md") to { path, anchor }. */
export function resolveLink(from: string, href: string): { path: string; anchor: string } {
  const [p, anchor = ''] = href.split('#');
  if (!p) return { path: from, anchor };
  const parts = from.split('/').slice(0, -1);
  for (const seg of p.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg) parts.push(seg);
  }
  return { path: parts.join('/'), anchor };
}

/** First H1 of a page (its title). */
export function titleOf(md: string, fallback: string): string {
  const m = /^#\s+(.+)$/m.exec(md);
  return m ? renderRefs(m[1]).replace(/\*\*/g, '').trim() : fallback;
}
