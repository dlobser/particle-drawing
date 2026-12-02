/**
 * One time view for every timeline tab (Frames, Dope sheet, Curves): a shared zoom/scroll (stored in
 * `useFrames.scrollX / pxPerFrame`), one ruler (frames/ruler.ts drawRuler: ticks, in/out, markers,
 * camera cuts, playhead) and one playhead (`useEditor.frame`).
 *
 * The Frames tab draws frame cells (cell f spans [f, f+1)); the key views draw keys at points. The
 * key axis is offset half a cell (`start = scrollX - 0.5`) so a key on frame f sits in the middle of
 * cell f and the playhead line lines up in every tab.
 */
import { useCallback, useEffect, useMemo, type RefObject } from 'react';
import type { PDDocument } from '../../core';
import { cameraCuts } from '../../engine/scene/cameras';
import { docStore } from '../state/session';
import { useFrames } from './framesState';
import { markers } from './ops';
import { drawRuler, type RulerMarker } from './ruler';
import { clampView, fitView, viewFromRange, wheelAction, zoomAt, ZOOM_MAX_PPF, type TimeViewState, type WheelTab } from './timeZoom';

/** Key-view axis (keys/timeRuler.ts TimeAxis). */
export interface KeyAxis {
  start: number;
  ppf: number;
}

export const MIN_PPF = 0.5;
export const MAX_PPF = ZOOM_MAX_PPF;

export function keyAxisFromFrames(scrollX: number, pxPerFrame: number): KeyAxis {
  return { start: scrollX - 0.5, ppf: pxPerFrame };
}

/** Write a key-view axis into the shared time view. */
export function setSharedKeyAxis(a: KeyAxis): void {
  setTimeView({ scrollX: a.start + 0.5, ppf: a.ppf });
}

// ---------------------------------------------------------------- the shared view (every tab, range bar)

const projectFrames = () => Math.max(1, docStore.doc.settings.frames);

export function getTimeView(): TimeViewState {
  const fs = useFrames.getState();
  return { scrollX: fs.scrollX, ppf: fs.pxPerFrame };
}

/** Set the shared zoom / scroll, clamped to the zoom limits (whole project .. ~80 px per frame). */
export function setTimeView(patch: Partial<TimeViewState>): void {
  const fs = useFrames.getState();
  const v = clampView({ ...getTimeView(), ...patch }, projectFrames(), fs.viewW);
  if (Math.abs(v.ppf - fs.pxPerFrame) > 1e-9) fs.setPrefs({ pxPerFrame: v.ppf }); // zoom persists
  if (v.scrollX !== fs.scrollX) useFrames.setState({ scrollX: v.scrollX });
}

/** Zoom time keeping the frame under time-area x under the cursor. */
export function zoomTimeAt(x: number, factor: number): void {
  const fs = useFrames.getState();
  setTimeView(zoomAt(getTimeView(), x, factor, projectFrames(), fs.viewW));
}

export function panTime(frames: number): void {
  setTimeView({ scrollX: useFrames.getState().scrollX + frames });
}

/** Whole project in view. */
export function fitTime(): void {
  setTimeView(fitView(projectFrames(), useFrames.getState().viewW));
}

/** Show frames [from, to) (range bar). */
export function setTimeRange(from: number, to: number, keep: 'from' | 'to'): void {
  setTimeView(viewFromRange(from, to, projectFrames(), useFrames.getState().viewW, keep));
}

/**
 * Wheel over a tab's time area (ruler + content): the one mapping of frames/timeZoom.ts wheelAction.
 * Native listener so preventDefault works (React's wheel listeners are passive; Ctrl+wheel would zoom
 * the page). `onValueZoom` gets Ctrl+wheel in the Curves tab.
 */
export function attachTimeWheel(el: HTMLElement, tab: WheelTab, onValueZoom?: (factor: number, e: WheelEvent) => void): () => void {
  const fn = (e: WheelEvent) => {
    const a = wheelAction(e, 'time', tab, useFrames.getState().pxPerFrame);
    if (a.kind === 'none' || a.kind === 'scrollRows') return;
    e.preventDefault();
    e.stopPropagation();
    if (a.kind === 'panTime') panTime(a.frames);
    else if (a.kind === 'zoomValue') onValueZoom?.(a.factor, e);
    else zoomTimeAt(e.clientX - el.getBoundingClientRect().left, a.factor);
  };
  el.addEventListener('wheel', fn, { passive: false });
  return () => el.removeEventListener('wheel', fn);
}

/** React: attach the time wheel to a ref'd element. */
export function useTimeWheel(ref: RefObject<HTMLElement | null>, tab: WheelTab, onValueZoom?: (factor: number, e: WheelEvent) => void): void {
  const cb = useMemo(() => ({ current: onValueZoom }), []);
  cb.current = onValueZoom;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return attachTimeWheel(el, tab, (f, e) => cb.current?.(f, e));
  }, [ref, tab, cb]);
}

/**
 * React: report a tab's time area (width, left offset inside the Timeline panel) so the range bar
 * lines up with it and the zoom limits know what "whole project fits" means.
 */
export function useTimeArea(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const report = () => {
      const host = el.closest('.pd-timeline') as HTMLElement | null;
      const r = el.getBoundingClientRect();
      const left = host ? r.left - host.getBoundingClientRect().left : 0;
      const fs = useFrames.getState();
      if (Math.abs(fs.viewW - r.width) > 0.5 || Math.abs(fs.viewLeft - left) > 0.5) useFrames.setState({ viewW: r.width, viewLeft: left });
    };
    const ro = new ResizeObserver(report);
    ro.observe(el);
    const host = el.closest('.pd-timeline');
    if (host) ro.observe(host);
    report();
    return () => ro.disconnect();
  }, [ref]);
}

/** React hook: the shared axis for the dope sheet / curve view, with a setter. */
export function useSharedKeyAxis(): [KeyAxis, (a: KeyAxis) => void] {
  const scrollX = useFrames((s) => s.scrollX);
  const ppf = useFrames((s) => s.pxPerFrame);
  const axis = useMemo(() => keyAxisFromFrames(scrollX, ppf), [scrollX, ppf]);
  const set = useCallback((a: KeyAxis) => setSharedKeyAxis(a), []);
  return [axis, set];
}

/** Project markers plus camera cut markers (spec "cameras": cuts show on the timeline ruler). */
export function rulerMarkers(doc: PDDocument): RulerMarker[] {
  const out: RulerMarker[] = markers(doc).map((m) => ({ ...m }));
  for (const c of cameraCuts(doc.settings)) {
    const cam = doc.nodes.find((n) => n.id === c.camera);
    out.push({ frame: c.t, label: `cut: ${cam?.name ?? 'camera'}`, color: '#ff8c3a' });
  }
  return out;
}

/** The one ruler, drawn for a key-view axis (dope sheet, curve view). */
export function drawSharedRuler(g: CanvasRenderingContext2D, doc: PDDocument, a: KeyAxis, w: number, h: number, frame: number): void {
  const s = doc.settings;
  drawRuler(g, {
    width: w,
    height: h,
    axis: { scrollX: a.start + 0.5, pxPerFrame: a.ppf },
    frames: s.frames,
    fps: s.fps,
    current: Math.round(frame),
    startNumber: (s.startNumber as number) ?? 0,
    display: useFrames.getState().timeDisplay,
    rangeIn: typeof s.rangeIn === 'number' ? s.rangeIn : undefined,
    rangeOut: typeof s.rangeOut === 'number' ? s.rangeOut : undefined,
    markers: rulerMarkers(doc),
  });
}
