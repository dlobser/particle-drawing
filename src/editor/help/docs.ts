/**
 * The help pages, bundled at build time (Vite ?raw imports, loaded on first use so they work offline
 * without weighing on startup), plus a small full-text search over their sections.
 */
import { plainText } from './render';
import { slugify, titleOf } from './markup';
import { HELP_BUNDLE_NAME, HELP_TOC } from './toc';

const loaders = import.meta.glob(['../../../docs/help/**/*.md', '!../../../docs/help/dist/**', '!../../../docs/help/**/_*.md'], {
  query: '?raw',
  import: 'default',
}) as Record<string, () => Promise<string>>;

const PREFIX = '../../../docs/help/';

export interface HelpPage {
  path: string;
  title: string;
  md: string;
}

export interface Section {
  path: string;
  pageTitle: string;
  heading: string;
  anchor: string;
  text: string;
  lower: string;
}

let cache: Promise<{ pages: Map<string, HelpPage>; sections: Section[] }> | null = null;

export function loadHelp() {
  if (!cache) {
    cache = (async () => {
      const pages = new Map<string, HelpPage>();
      await Promise.all(
        Object.entries(loaders).map(async ([k, load]) => {
          const path = k.slice(PREFIX.length);
          const md = await load();
          pages.set(path, { path, title: titleOf(md, path), md });
        }),
      );
      return { pages, sections: sectionsOf(pages) };
    })();
  }
  return cache;
}

/** Pages in contents order, then any page not listed in the contents. */
export function orderedPaths(pages: Map<string, HelpPage>): string[] {
  const listed = HELP_TOC.flatMap((s) => s.pages).filter((p) => pages.has(p));
  return [...listed, ...[...pages.keys()].filter((p) => !listed.includes(p)).sort()];
}

function sectionsOf(pages: Map<string, HelpPage>): Section[] {
  const out: Section[] = [];
  for (const path of orderedPaths(pages)) {
    const page = pages.get(path)!;
    const seen = new Map<string, number>();
    let heading = page.title;
    let anchor = '';
    let buf: string[] = [];
    let fence = false;
    const flush = () => {
      const text = plainText(buf.join('\n'));
      if (text) out.push({ path, pageTitle: page.title, heading, anchor, text, lower: `${heading} ${text}`.toLowerCase() });
      buf = [];
    };
    for (const line of page.md.split('\n')) {
      if (/^(```|~~~)/.test(line)) fence = !fence;
      const h = !fence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (h) {
        flush();
        const base = slugify(h[2]);
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        anchor = n ? `${base}-${n}` : base;
        heading = plainText(h[2]);
        continue;
      }
      buf.push(line);
    }
    flush();
  }
  return out;
}

export interface Hit {
  section: Section;
  score: number;
  snippet: string;
}

/** Full-text search: every word must appear in the section (or its heading); headings and tutorials rank higher. */
export function search(sections: Section[], query: string, limit = 40): Hit[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits: Hit[] = [];
  for (const s of sections) {
    if (!terms.every((t) => s.lower.includes(t))) continue;
    let score = 0;
    const head = s.heading.toLowerCase();
    for (const t of terms) {
      if (head.includes(t)) score += 10;
      if (s.pageTitle.toLowerCase().includes(t)) score += 4;
      score += Math.min(5, s.lower.split(t).length - 1);
    }
    if (s.path.startsWith('tutorials/')) score += 3;
    if (s.path === 'troubleshooting.md') score += 2;
    if (s.path === 'reference/properties.md' || s.path === 'reference/shortcuts.md') score -= 2;
    const i = s.text.toLowerCase().indexOf(terms[0]);
    const from = Math.max(0, i - 60);
    const snippet = (from > 0 ? '…' : '') + s.text.slice(from, from + 180) + (from + 180 < s.text.length ? '…' : '');
    hits.push({ section: s, score, snippet });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** The prebuilt one-file export (docs/help/dist), loaded on demand. */
export async function loadBundle(): Promise<string> {
  const mod = await import('../../../docs/help/dist/particle-drawing-help.md?raw');
  return mod.default as string;
}

export { HELP_BUNDLE_NAME };
