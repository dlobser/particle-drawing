/**
 * The Help window: contents tree (tutorials first after the introduction), full-text search over the
 * bundled pages, the page itself with working links between pages, Back, and the download / copy
 * buttons for the one-file export. Opened from Help > Help (F1 or ?) and the "?" on dock tab rows.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadHelp, orderedPaths, search, type HelpPage, type Section } from './docs';
import { resolveLink } from './markup';
import { highlight, renderMarkdown } from './render';
import { closeHelp, openHelp, useHelp } from './state';
import { HELP_TOC } from './toc';
import { copyHelpToClipboard, downloadHelp } from './exportHelp';

export function HelpWindow() {
  const { open, path, anchor, query, nav, back } = useHelp();
  const [data, setData] = useState<{ pages: Map<string, HelpPage>; sections: Section[] } | null>(null);
  const [note, setNote] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && !data) void loadHelp().then(setData);
  }, [open, data]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeHelp();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open]);

  const page = data?.pages.get(path);
  const terms = query.trim() ? query.trim().split(/\s+/) : [];
  const html = useMemo(() => (page ? renderMarkdown(page.md) : ''), [page]);
  const hits = useMemo(() => (data && query.trim() ? search(data.sections, query) : []), [data, query]);

  useEffect(() => {
    const el = body.current;
    if (!el || !page) return;
    if (anchor) {
      const t = el.querySelector(`[id="${CSS.escape(anchor)}"]`);
      if (t) {
        t.scrollIntoView({ block: 'start' });
        return;
      }
    }
    el.scrollTop = 0;
  }, [page, anchor, nav]);

  if (!open) return null;

  const onBodyClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a[data-help-link]') as HTMLAnchorElement | null;
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') ?? '';
    const r = resolveLink(path, href);
    openHelp(r.path, r.anchor);
  };

  const goBack = () => {
    const prev = back[back.length - 1];
    if (!prev) return;
    useHelp.setState((s) => ({ path: prev.path, anchor: prev.anchor, back: s.back.slice(0, -1), nav: s.nav + 1, query: '' }));
  };

  const flash = (s: string) => {
    setNote(s);
    setTimeout(() => setNote(''), 4000);
  };

  const listed = new Set(HELP_TOC.flatMap((s) => s.pages));
  const others = data ? orderedPaths(data.pages).filter((p) => !listed.has(p)) : [];

  return (
    <div className="pd-help" role="dialog" aria-label="Help" onPointerDown={(e) => e.stopPropagation()}>
      <div className="pd-help-bar">
        <strong>Help</strong>
        <button className="pd-btn pd-small" disabled={!back.length} onClick={goBack} title="Back to the previous page">◀ Back</button>
        <input
          ref={searchBox}
          className="pd-input pd-help-search"
          placeholder="Search the help (e.g. pressure)"
          value={query}
          onChange={(e) => useHelp.setState({ query: e.target.value })}
        />
        <span className="pd-help-note">{note}</span>
        <button className="pd-btn pd-small" onClick={() => void downloadHelp().then(flash, (e: Error) => flash(`Download failed: ${e.message}`))} title="Save all help as one Markdown file to give to an AI assistant">Download all</button>
        <button className="pd-btn pd-small" onClick={() => void copyHelpToClipboard().then(flash, (e: Error) => flash(`Copy failed: ${e.message}`))} title="Copy all help (one Markdown file) to the clipboard">Copy all</button>
        <button className="pd-btn pd-small" onClick={closeHelp} title="Close (Escape)">✕</button>
      </div>
      <div className="pd-help-main">
        <nav className="pd-help-toc">
          {HELP_TOC.map((sec) => (
            <div key={sec.title} className="pd-help-toc-sec">
              <div className="pd-help-toc-title">{sec.title}</div>
              {sec.pages
                .filter((p) => data?.pages.has(p))
                .map((p) => (
                  <button key={p} className={`pd-help-toc-item ${p === path && !query ? 'pd-help-toc-active' : ''}`} onClick={() => openHelp(p)}>
                    {data!.pages.get(p)!.title}
                  </button>
                ))}
            </div>
          ))}
          {others.length ? (
            <div className="pd-help-toc-sec">
              <div className="pd-help-toc-title">More</div>
              {others.map((p) => (
                <button key={p} className={`pd-help-toc-item ${p === path ? 'pd-help-toc-active' : ''}`} onClick={() => openHelp(p)}>
                  {data!.pages.get(p)!.title}
                </button>
              ))}
            </div>
          ) : null}
        </nav>
        <div className="pd-help-body" ref={body} onClick={onBodyClick}>
          {!data ? (
            <p>Loading help…</p>
          ) : query.trim() ? (
            <div className="pd-help-results">
              <p className="pd-help-muted">{hits.length ? `${hits.length}${hits.length === 40 ? '+' : ''} sections match "${query.trim()}"` : `Nothing matches "${query.trim()}".`}</p>
              {hits.map((h, i) => (
                <button key={i} className="pd-help-hit" onClick={() => openHelp(h.section.path, h.section.anchor)}>
                  <span className="pd-help-hit-title" dangerouslySetInnerHTML={{ __html: highlight(`<b>${escapeHtml(h.section.heading)}</b>`, terms) }} />
                  <span className="pd-help-hit-page">{h.section.pageTitle}</span>
                  <span className="pd-help-hit-snip" dangerouslySetInnerHTML={{ __html: highlight(`<i>${escapeHtml(h.snippet)}</i>`, terms) }} />
                </button>
              ))}
            </div>
          ) : page ? (
            <article className="pd-help-page" dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <p>
              Page not found: {path}. <button className="pd-btn pd-small" onClick={() => openHelp('index.md')}>Contents</button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
