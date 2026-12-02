/**
 * 3D view state (editor only, never in the document): viewport layout, the work camera, render
 * camera padlock, the active surface and the follow-view page settings.
 *
 * The render camera padlock is session state: it starts locked and relocks whenever a document
 * is loaded (see installView3dSession in viewport3d/session3d.ts).
 */
import { create } from 'zustand';
import type { Id } from '../../core';
import { identityView, type ViewTransform } from '../../engine/camera';
import { defaultOrbit, type LookThrough, type OrbitCamera } from '../../engine/scene/cameras';

export type ViewLayout = 'render' | 'split' | 'work';
export type PaneId = 'render' | 'work';
export type FollowMode = 'follow' | 'fixed';
export type WidthMode = 'screen' | 'world';

export interface Bookmark {
  name: string;
  orbit: OrbitCamera;
}

export interface View3dState {
  layout: ViewLayout;
  /** Pane maximised by a Space tap (null = normal layout). */
  maximised: PaneId | null;
  /** Split direction: side by side (row) or stacked (column). */
  splitDir: 'row' | 'column';
  /** Fraction of the space given to the render pane in split layout. */
  splitRatio: number;
  /** Pane the pointer was last over (tools and shortcuts act on it). */
  activePane: PaneId;
  work: OrbitCamera;
  /**
   * What each pane looks through (view state, never in the document, not undoable): 'shot' follows
   * the camera cuts, 'work' the orbit camera, `cam:<id>` one render camera. Saved with the other view
   * prefs; camera ids belong to one project, so a look at a camera another project does not have
   * falls back to the shot.
   */
  look: Record<PaneId, LookThrough>;
  /** 2D view of the work pane while it looks through a render camera (the render pane uses the editor view). */
  workPaneView: ViewTransform;
  bookmarks: Bookmark[];
  renderCamUnlocked: boolean;
  /** Active drawing surface; null = the Home Plane. */
  activeSurfaceId: Id | null;
  followMode: FollowMode;
  /** Distance from the camera for new follow-view pages (null = through the pivot). */
  followDepth: number | null;
  /** Pivot the follow page passes through: scene origin or the last stroke. */
  followPivot: 'origin' | 'lastStroke';
  /** Depth snapping step in units (0 = off). */
  depthSnap: number;
  /** Scale surfaces about the camera when moving them in depth (screen size kept). */
  depthCompensate: boolean;
  widthMode: WidthMode;
  /** Surface guide opacity (grid / contours), 0 hides them. */
  guideOpacity: number;
  /** Show the resolution gate and dim outside it. */
  gate: boolean;
  /** Extra area shown beyond the frame, as a fraction (0.1 = 10 %). */
  overscan: number;
  /** Preference: relock the render camera after `autoRelockSeconds` without camera edits. */
  autoRelock: boolean;
  autoRelockSeconds: number;
}

const KEY = 'pd.view3d.v1';

function load(): Partial<View3dState> {
  try {
    const s = localStorage.getItem(KEY);
    return s ? (JSON.parse(s) as Partial<View3dState>) : {};
  } catch {
    return {};
  }
}

const saved = load();

export const useView3d = create<View3dState>()(() => ({
  layout: 'render',
  maximised: null,
  splitDir: saved.splitDir ?? 'row',
  splitRatio: saved.splitRatio ?? 0.5,
  activePane: 'render',
  work: saved.work ?? defaultOrbit(1080),
  look: { render: saved.look?.render ?? 'shot', work: saved.look?.work ?? 'work' },
  workPaneView: identityView(),
  bookmarks: saved.bookmarks ?? [],
  renderCamUnlocked: false,
  activeSurfaceId: null,
  followMode: saved.followMode ?? 'fixed',
  followDepth: null,
  followPivot: saved.followPivot ?? 'origin',
  depthSnap: saved.depthSnap ?? 0,
  depthCompensate: true,
  widthMode: saved.widthMode ?? 'screen',
  guideOpacity: saved.guideOpacity ?? 0.35,
  gate: true,
  overscan: saved.overscan ?? 0,
  autoRelock: saved.autoRelock ?? true,
  autoRelockSeconds: saved.autoRelockSeconds ?? 30,
}));

let timer: ReturnType<typeof setTimeout> | null = null;
useView3d.subscribe((s) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      const { splitDir, splitRatio, work, look, bookmarks, followMode, followPivot, depthSnap, widthMode, guideOpacity, overscan, autoRelock, autoRelockSeconds } = s;
      localStorage.setItem(KEY, JSON.stringify({ splitDir, splitRatio, work, look, bookmarks, followMode, followPivot, depthSnap, widthMode, guideOpacity, overscan, autoRelock, autoRelockSeconds }));
    } catch {
      /* storage blocked */
    }
  }, 500);
});

/** Panes visible for the current layout (maximised wins). */
export function visiblePanes(s: Pick<View3dState, 'layout' | 'maximised'>): PaneId[] {
  if (s.maximised) return [s.maximised];
  if (s.layout === 'split') return ['render', 'work'];
  return [s.layout];
}
