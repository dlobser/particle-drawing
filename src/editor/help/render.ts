/**
 * A small Markdown renderer for the help pages (headings, paragraphs, lists, block quotes, tables,
 * code, emphasis, links, <a id> anchors, rules) to an HTML string. Everything is escaped; the only
 * raw HTML kept is `<a id="...">`. [[kind:...]] references become styled spans.
 */
import { slugify, type RefKind } from './markup';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const REF = /\[\[(menu|tool|key|panel|prop|ui|ws):([^\]\n]+?)\]\]/g;

function refHtml(kind: RefKind, body: string): string {
  if (kind === 'key') {
    const k = body.replace(/@(painter|maya)$/, '').replace(/BracketLeft/g, '[').replace(/BracketRight/g, ']');
    return `<kbd class="pd-help-key">${esc(k)}</kbd>`;
  }
  const text = kind === 'menu' || kind === 'panel' ? body.split(/\s+>\s+/).map(esc).join(' <span class="pd-help-sep">›</span> ') : esc(body);
  return `<span class="pd-help-ref pd-help-ref-${kind}">${text}</span>`;
}

/** Inline Markdown to HTML. */
export function inline(src: string): string {
  // protect code spans
  const codes: string[] = [];
  let s = src.replace(/`([^`\n]+)`/g, (_m, c: string) => {
    codes.push(`<code>${esc(c)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  const refs: string[] = [];
  s = s.replace(REF, (_m, k: RefKind, b: string) => {
    refs.push(refHtml(k, b.trim()));
    return `\u0001${refs.length - 1}\u0001`;
  });
  const anchors: string[] = [];
  s = s.replace(/<a\s+id="([^"]+)"><\/a>/g, (_m, id: string) => {
    anchors.push(`<a id="${esc(id)}"></a>`);
    return `\u0002${anchors.length - 1}\u0002`;
  });
  s = esc(s);
  s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, t: string, href: string) => {
    const external = /^[a-z]+:/i.test(href);
    return `<a href="${href}" class="pd-help-link"${external ? ' target="_blank" rel="noopener"' : ' data-help-link="1"'}>${t}</a>`;
  });
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => refs[+i]);
  s = s.replace(/\u0002(\d+)\u0002/g, (_m, i: string) => anchors[+i]);
  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codes[+i]);
  return s;
}

/** Highlight search terms in rendered HTML text nodes. */
export function highlight(html: string, terms: string[]): string {
  const t = terms.filter((x) => x.length > 1).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!t.length) return html;
  const re = new RegExp(`(${t.join('|')})`, 'gi');
  return html.replace(/>([^<]+)</g, (_m, text: string) => `>${text.replace(re, '<mark>$1</mark>')}<`);
}

interface ListFrame {
  type: 'ul' | 'ol';
  indent: number;
}

/** Markdown page to HTML; headings get GitHub-style ids (deduplicated). */
export function renderMarkdown(md: string): string {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  const seen = new Map<string, number>();
  const lists: ListFrame[] = [];
  let para: string[] = [];
  let quote: string[] = [];

  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  const closeLists = (indent = -1) => {
    while (lists.length && lists[lists.length - 1].indent > indent) out.push(`</li></${lists.pop()!.type}>`);
  };
  const flushQuote = () => {
    if (quote.length) out.push(`<blockquote>${renderMarkdown(quote.join('\n'))}</blockquote>`);
    quote = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^>\s?/.test(line)) {
      flushPara();
      closeLists();
      quote.push(line.replace(/^>\s?/, ''));
      continue;
    }
    flushQuote();
    if (/^<!--/.test(line)) {
      while (i < lines.length && !lines[i].includes('-->')) i++;
      continue;
    }
    const fence = /^(```|~~~)/.exec(line);
    if (fence) {
      flushPara();
      closeLists();
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith(fence[1])) code.push(lines[i++]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      flushPara();
      closeLists();
      const base = slugify(h[2]);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const id = n ? `${base}-${n}` : base;
      out.push(`<h${h[1].length} id="${esc(id)}">${inline(h[2])}</h${h[1].length}>`);
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      flushPara();
      closeLists();
      out.push('<hr>');
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      flushPara();
      closeLists();
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, '|')));
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      i--;
      out.push(`<div class="pd-help-table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) {
      flushPara();
      const indent = li[1].length;
      const type = /\d/.test(li[2]) ? 'ol' : 'ul';
      const top = lists[lists.length - 1];
      if (!top || indent > top.indent) {
        const start = type === 'ol' ? Number(li[2].slice(0, -1)) : 1;
        out.push(`<${type}${type === 'ol' && start !== 1 ? ` start="${start}"` : ''}><li>`);
        lists.push({ type, indent });
      } else {
        closeLists(indent);
        const cur = lists[lists.length - 1];
        if (cur && cur.type !== type) {
          out.push(`</li></${lists.pop()!.type}><${type}><li>`);
          lists.push({ type, indent });
        } else out.push('</li><li>');
      }
      out.push(inline(li[3]));
      continue;
    }
    if (!line.trim()) {
      flushPara();
      // a blank line inside a list keeps the list open if the next line continues it
      const next = lines[i + 1] ?? '';
      if (lists.length && !/^\s+\S/.test(next) && !/^(\s*)([-*]|\d+\.)\s+/.test(next)) closeLists();
      continue;
    }
    if (lists.length && /^\s+\S/.test(line)) {
      // continuation of a list item
      out.push(`<div class="pd-help-cont">${inline(line.trim())}</div>`);
      continue;
    }
    if (/^<a\s+id="[^"]+"><\/a>\s*$/.test(line.trim())) {
      flushPara();
      out.push(inline(line.trim()));
      continue;
    }
    closeLists();
    para.push(line.trim());
  }
  flushPara();
  flushQuote();
  closeLists();
  return out.join('\n');
}

/** Plain text of a Markdown chunk for search snippets. */
export function plainText(md: string): string {
  return md
    .replace(REF, '$2')
    .replace(/\[([^\]\n]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[*#>|`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
