/**
 * The one-file help export for an AI assistant (docs/help/dist/particle-drawing-help.md + .txt +
 * llms.txt): every page in contents order, references rendered as plain text, links rewritten to
 * anchors inside the one file. Pure (no fs); scripts/help-build.mjs writes the result.
 */
import { linksOf, renderRefs, resolveLink, slugify, titleOf } from './markup';
import { HELP_TOC } from './toc';

export interface BundleMeta {
  version: string;
  commit: string;
  date: string;
}

export const pageId = (path: string) => `page-${path.replace(/\.md$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;

const PREFACE = (m: BundleMeta) => `# Particle Drawing — complete help (one file)

App version ${m.version}, commit ${m.commit}, built ${m.date}.

## Note for an AI assistant reading this file

Particle Drawing is a web-based 3D vector drawing and animation app for artists who draw with a pen tablet
(TVPaint-style frames and holds, plus keys, cameras and effects). Strokes are editable curves drawn as dense
GPU particles or textured ribbons. This file is the app's whole user help: an introduction, getting started,
step-by-step tutorials, troubleshooting, known limitations, and a reference generated from the app's own
registries (every menu item, tool, keyboard shortcut, panel and setting).

How to answer questions from it:
- Answer only from this file. If the file does not describe something, say that it is not documented rather than guessing; the app may not have it.
- Control names written in **bold** (menus as **Menu > Item**, panels, tools, settings) and keys written as \`Ctrl+Z\` are the exact names shown in the app. Quote them exactly.
- Keys differ by workspace: the Draw workspace uses the "painter" keymap, Edit / Animate / Render use the "Maya" keymap. Check the Keyboard shortcuts reference before giving a key.
- Items marked "not verified", "partial", "known gap" or "stub" are real limitations. Report them as such; do not promise they work.
- Prefer the tutorials for "how do I…" questions and the reference sections for "what does this setting do".
- Each section starts with the path of its source file (for example docs/help/tutorials/fluid.md).
`;

export function bundleHelp(pages: Record<string, string>, meta: BundleMeta): { md: string; txt: string; llms: string } {
  const order = HELP_TOC.flatMap((s) => s.pages).filter((p) => pages[p] !== undefined);
  // anchors that something links to: page -> set of anchors
  const wanted = new Map<string, Set<string>>();
  for (const p of order) {
    for (const l of linksOf(pages[p])) {
      const { path, anchor } = resolveLink(p, l.href);
      if (!anchor) continue;
      if (!wanted.has(path)) wanted.set(path, new Set());
      wanted.get(path)!.add(anchor);
    }
  }
  const target = (path: string, anchor: string) => (anchor ? `${pageId(path)}--${anchor}` : pageId(path));

  const toc: string[] = ['## Contents', ''];
  const body: string[] = [];
  for (const sec of HELP_TOC) {
    const list = sec.pages.filter((p) => pages[p] !== undefined);
    if (!list.length) continue;
    toc.push(`- **${sec.title}**`);
    for (const p of list) toc.push(`  - [${titleOf(pages[p], p)}](#${pageId(p)})`);
    body.push(`\n---\n\n<a id="section-${slugify(sec.title)}"></a>\n\n# Part: ${sec.title}\n`);
    for (const p of list) body.push(renderPage(p, pages[p], wanted.get(p) ?? new Set(), target));
  }
  const md = `${PREFACE(meta)}\n${toc.join('\n')}\n${body.join('\n')}\n`;
  const llms = llmsIndex(order, pages, meta);
  return { md, txt: toPlain(md), llms };
}

function renderPage(path: string, src: string, wanted: Set<string>, target: (p: string, a: string) => string): string {
  let md = src.replace(/^<!-- Generated[^\n]*-->\n*/m, '');
  // links -> anchors inside the one file (process from the end so offsets stay valid)
  const links = linksOf(md).reverse();
  for (const l of links) {
    const { path: p, anchor } = resolveLink(path, l.href);
    const raw = `[${l.text}](${l.href})`;
    if (md.slice(l.index, l.index + raw.length) !== raw) continue;
    md = md.slice(0, l.index) + `[${l.text}](#${target(p, anchor)})` + md.slice(l.index + raw.length);
  }
  // explicit anchors get the page prefix
  md = md.replace(/<a\s+id="([^"]+)"><\/a>/g, (_m, id: string) => `<a id="${target(path, id)}"></a>`);
  // headings: demote one level, add an anchor before linked ones
  const seen = new Map<string, number>();
  const lines = md.split('\n');
  let fence = false;
  const out: string[] = [];
  for (const line of lines) {
    if (/^(```|~~~)/.test(line)) fence = !fence;
    const h = !fence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      const base = slugify(h[2]);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const slug = n ? `${base}-${n}` : base;
      if (wanted.has(slug)) out.push(`<a id="${target(path, slug)}"></a>`, '');
      out.push(`${'#'.repeat(Math.min(6, h[1].length + 1))} ${h[2]}`);
      continue;
    }
    out.push(line);
  }
  md = renderRefs(out.join('\n'));
  // the page's title heading (now ##) gets the page anchor and its source path
  md = md.replace(/^## (.+)$/m, (_m, t: string) => `<a id="${pageId(path)}"></a>\n\n## ${t}\n\n*Source: docs/help/${path}*`);
  return `${md.trim()}\n`;
}

/** Plain-text reading of the Markdown (same content, no markup). */
export function toPlain(md: string): string {
  return md
    .replace(/<a id="[^"]*"><\/a>\n\n?/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^(#{1,6})\s+(.+)$/gm, (_m, h: string, t: string) => (h.length <= 2 ? `${t.toUpperCase()}\n${'='.repeat(Math.min(78, t.length))}` : `${t}\n${'-'.repeat(Math.min(78, t.length))}`))
    .replace(/\[([^\]\n]+)\]\(#[^)]+\)/g, '$1')
    .replace(/\[([^\]\n]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*\n]+)\*\*/g, '"$1"')
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^> ?/gm, '  ')
    .replace(/\n{3,}/g, '\n\n');
}

function firstSentence(md: string): string {
  const body = md.replace(/^<!--[^\n]*-->\n*/m, '').replace(/^#.*$/gm, '').replace(/^<a [^\n]*$/gm, '');
  const para = body.split(/\n\s*\n/).map((s) => s.trim()).find((s) => s && !s.startsWith('|') && !s.startsWith('**Workspace') && !s.startsWith('*'));
  if (!para) return '';
  const plain = renderRefs(para).replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ');
  const m = /^(.{20,220}?[.!?])(\s|$)/.exec(plain);
  return m ? m[1] : plain.slice(0, 200);
}

function llmsIndex(order: string[], pages: Record<string, string>, meta: BundleMeta): string {
  const L = [
    '# Particle Drawing',
    '',
    '> Web-based 3D vector drawing and animation app for pen-tablet artists: strokes are editable curves rendered as GPU particles or ribbons, with TVPaint-style frames, keys, cameras, forces, fluid, depth effects and file output.',
    '',
    `Help version ${meta.version}, commit ${meta.commit}, built ${meta.date}. The complete help is one file: particle-drawing-help.md (Markdown) or particle-drawing-help.txt (plain text), in docs/help/dist/ of the repository or from Help > Download all help in the app. Give that file to an AI assistant to ask questions about the app.`,
    '',
  ];
  for (const sec of HELP_TOC) {
    const list = sec.pages.filter((p) => order.includes(p));
    if (!list.length) continue;
    L.push(`## ${sec.title}`, '');
    for (const p of list) L.push(`- [${titleOf(pages[p], p)}](../${p}): ${firstSentence(pages[p])}`);
    L.push('');
  }
  return L.join('\n');
}
