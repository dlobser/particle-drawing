/**
 * Frames UI state (Zustand): onion skin settings, playback options, cell selection, clipboard and
 * the timeline's horizontal zoom/scroll. The current frame and play/pause live in the editor store
 * (useEditor.frame / .playing) so every timeline view (Frames, Dope sheet, Curves) shares them.
 * Onion and playback preferences persist in localStorage.
 */
import { create } from 'zustand';
import type { Id } from '../../core';
import { defaultOnionSettings, MAX_ONION_STEPS, setOnionSource, type OnionSettings } from '../../engine/onion';
import { useEditor } from '../state/editorStore';
import { activeLayerId, requestRender } from '../state/session';
import type { CellClip, DrawOnHeld } from './timeline';

export type LoopMode = 'loop' | 'pingpong' | 'once';
export type TimeDisplay = 'frames' | 'seconds' | 'timecode';

export interface CellSelection {
  /** Layer ids covered (in display order is not required). */
  layerIds: Id[];
  from: number;
  to: number;
}

export interface FramesPrefs {
  onion: OnionSettings;
  /** Drawing inside a held exposure starts a new drawing ("new") or adds to the held one ("add"). */
  drawOnHeld: DrawOnHeld;
  /** A drawing made on an empty frame holds until the next drawing (off: one frame, TVPaint). */
  autoHold: boolean;
  loop: LoopMode;
  /** Play only between the in and out marks. */
  useRange: boolean;
  /** Real-time playback drops frames to keep sync; off = every frame, as fast as possible (<= fps). */
  realtime: boolean;
  timeDisplay: TimeDisplay;
  /** Timeline zoom. */
  pxPerFrame: number;
  /** Audio scrub while dragging the playhead. */
  scrubAudio: boolean;
}

export interface FramesState extends FramesPrefs {
  /** Playback direction while playing (1 forward, -1 backward). */
  direction: 1 | -1;
  selection: CellSelection | null;
  clip: CellClip | null;
  /** First visible frame (timeline horizontal scroll). */
  scrollX: number;
  /** Width (px) of the active tab's time area and its left offset in the Timeline panel (range bar, zoom limits). */
  viewW: number;
  viewLeft: number;
  setOnion(patch: Partial<OnionSettings>): void;
  setPrefs(patch: Partial<FramesPrefs>): void;
  setSelection(sel: CellSelection | null): void;
}

const PREFS_KEY = 'pd.frames.v1';

function defaults(): FramesPrefs {
  return {
    onion: defaultOnionSettings(),
    drawOnHeld: 'add',
    autoHold: false,
    loop: 'loop',
    useRange: false,
    realtime: true,
    timeDisplay: 'frames',
    pxPerFrame: 14,
    scrubAudio: true,
  };
}

function load(): FramesPrefs {
  const d = defaults();
  try {
    const s = localStorage.getItem(PREFS_KEY);
    if (!s) return d;
    const p = JSON.parse(s) as Partial<FramesPrefs> & { heldRev?: number };
    // The default changed from 'new' to 'add' (TVPaint: drawing on a held frame draws into that drawing).
    // Prefs saved before that carry the old default, not a choice, so reset them once.
    if (p.heldRev !== 2) delete p.drawOnHeld;
    delete p.heldRev;
    return { ...d, ...p, onion: { ...d.onion, ...(p.onion ?? {}) } };
  } catch {
    return d;
  }
}

function save(s: FramesState) {
  const { onion, drawOnHeld, autoHold, loop, useRange, realtime, timeDisplay, pxPerFrame, scrubAudio } = s;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ heldRev: 2, onion, drawOnHeld, autoHold, loop, useRange, realtime, timeDisplay, pxPerFrame, scrubAudio }));
  } catch {
    /* storage blocked */
  }
}

export const useFrames = create<FramesState>()((set, get) => ({
  ...load(),
  direction: 1,
  selection: null,
  clip: null,
  scrollX: 0,
  viewW: 0,
  viewLeft: 0,
  setOnion(patch) {
    const o = { ...get().onion, ...patch };
    o.prev = Math.max(0, Math.min(MAX_ONION_STEPS, Math.round(o.prev)));
    o.next = Math.max(0, Math.min(MAX_ONION_STEPS, Math.round(o.next)));
    set({ onion: o });
    save(get());
    requestRender();
  },
  setPrefs(patch) {
    set(patch);
    save(get());
    requestRender();
  },
  setSelection(selection) {
    set({ selection });
  },
}));

// The engine asks this on every viewport render.
setOnionSource(() => ({ settings: useFrames.getState().onion, activeLayerId: activeLayerId() }));
// The active layer decides the onion scope "current layer".
useEditor.subscribe((s, p) => {
  if (s.activeLayerId !== p.activeLayerId) requestRender();
});

/** Format a frame for display (frame number, seconds+frames, or SMPTE-like timecode). */
export function formatFrame(frame: number, fps: number, mode: TimeDisplay, startNumber = 0): string {
  const f = frame + startNumber;
  const r = Math.max(1, Math.round(fps));
  if (mode === 'frames') return String(f);
  const sec = Math.floor(f / r);
  const ff = f - sec * r;
  if (mode === 'seconds') return `${sec}s ${String(ff).padStart(2, '0')}f`;
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}:${p(ff)}`;
}
