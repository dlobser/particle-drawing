/**
 * Collapsible group of rows in the sound style editor. Open / closed is remembered for the session
 * per section id (shared by every sound style, so the panel keeps its shape when switching Looks).
 */
import type { ReactNode } from 'react';
import { create } from 'zustand';

interface SectionState {
  open: Record<string, boolean>;
  setOpen(id: string, open: boolean): void;
}

export const useSoundSections = create<SectionState>((set) => ({
  open: {},
  setOpen: (id, open) => set((s) => ({ open: { ...s.open, [id]: open } })),
}));

/** Open a section (and scroll it into view on the next frame). */
export function revealSoundSection(id: string): void {
  useSoundSections.getState().setOpen(id, true);
  requestAnimationFrame(() => document.querySelector(`[data-sound-section="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
}

export function SoundSection(p: { id: string; title: string; defaultOpen?: boolean; summary?: string; forceOpen?: boolean; children: ReactNode }) {
  const stored = useSoundSections((s) => s.open[p.id]);
  const setOpen = useSoundSections((s) => s.setOpen);
  const open = p.forceOpen || (stored ?? p.defaultOpen ?? true);
  return (
    <div className={`pds-section ${open ? 'pds-open' : ''}`} data-sound-section={p.id}>
      <button type="button" className="pds-section-head" aria-expanded={open} onClick={() => setOpen(p.id, !open)}>
        <span className="pds-caret">{open ? '▾' : '▸'}</span>
        <span className="pds-section-title">{p.title}</span>
        {!open && p.summary ? <span className="pds-section-summary">{p.summary}</span> : null}
      </button>
      {open ? <div className="pds-section-body">{p.children}</div> : null}
    </div>
  );
}
