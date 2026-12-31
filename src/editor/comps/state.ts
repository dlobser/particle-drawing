/**
 * Comps UI state (Zustand, not document data): the comp picked in the Comps panel, the way back to parent
 * comps (opened by double-clicking a clip), the clip clipboard and the timeline's clip context menu.
 *
 * The trail follows the document: switching comps by undo / redo, a new or opened file, or a comp tab keeps
 * only the steps that still lead to the open comp (`syncTrail`, run on every document change).
 */
import { create } from 'zustand';
import type { Clip, Id, Track } from '../../core';
import { docStore } from '../state/session';

export interface TrailStep {
  /** The parent comp the user came from. */
  compId: Id;
  /** The clip that was opened (in that comp). */
  clipId: Id;
  /** The parent frame the user was on. */
  frame: number;
}

export interface ClipClipboard {
  /** Deep copies, in time order. */
  clips: Clip[];
  /** Tracks of those clips (deep copies; targets are the copied clips' old ids). */
  tracks: Track[];
}

export interface ClipMenuState {
  /** Client (viewport) px. */
  x: number;
  y: number;
  /** Clips the menu acts on (empty: the menu was opened on an empty part of a comp layer). */
  clipIds: Id[];
  layerId: Id;
  /** Parent frame under the pointer. */
  frame: number;
}

interface CompsUi {
  /** Comp highlighted in the Comps panel (the one "Add comp to timeline" uses). */
  selectedComp: Id | null;
  /** Parents of the open comp, outermost first (breadcrumb). */
  trail: TrailStep[];
  /** The comp the trail leads to (the open comp when it was last extended). */
  trailTip: Id | null;
  clipboard: ClipClipboard | null;
  menu: ClipMenuState | null;
  /** Comp being renamed inline in the Comps panel. */
  renaming: Id | null;
}

export const useCompsUi = create<CompsUi>()(() => ({ selectedComp: null, trail: [], trailTip: null, clipboard: null, menu: null, renaming: null }));

/** Keep the trail consistent with the open comp (after undo, redo, tabs, file open). */
export function syncTrail(open: Id | undefined): void {
  const s = useCompsUi.getState();
  if (!s.trail.length || open === s.trailTip) return;
  const i = s.trail.findIndex((t) => t.compId === open);
  if (i >= 0) useCompsUi.setState({ trail: s.trail.slice(0, i), trailTip: open ?? null });
  else useCompsUi.setState({ trail: [], trailTip: null });
}

docStore.subscribe((c) => {
  if (c.reset) syncTrail(docStore.doc.openComp);
  const sel = useCompsUi.getState().selectedComp;
  if (sel && !docStore.doc.comps?.some((x) => x.id === sel)) useCompsUi.setState({ selectedComp: null });
});
