/**
 * One time view for every timeline tab (Frames, Dope sheet, Curves): a shared zoom/scroll (stored in
 * `useFrames.scrollX / pxPerFrame`), one ruler (frames/ruler.ts drawRuler: ticks, in/out, markers,
 * camera cuts, playhead) and one playhead (`useEditor.frame`).
 *
 * The Frames tab draws frame cells (cell f spans [f, f+1)); the key views draw keys at points. The
 * key axis is offset half a cell (`start = scrollX - 0.5`) so a key on frame f sits in the middle of
 * cell f and the playhead line lines up in every tab.
 */
import { useCallback, useMemo } from 'react';
import type { PDDocument } from '../../core';
import { cameraCuts } from '../../engine/scene/cameras';
import { useFrames } from './framesState';
import { markers } from './ops';
import { drawRuler, type RulerMarker } from './ruler';

/** Key-view axis (keys/timeRuler.ts TimeAxis). */
export interface KeyAxis {
  start: number;
  ppf: number;
}

export const MIN_PPF = 0.5;
export const MAX_PPF = 200;

export function keyAxisFromFrames(scrollX: number, pxPerFrame: number): KeyAxis {
  return { start: scrollX - 0.5, ppf: pxPerFrame };
}

/** Write a key-view axis into the shared time view. */
export function setSharedKeyAxis(a: KeyAxis): void {
  const fs = useFrames.getState();
  const ppf = Math.min(MAX_PPF, Math.max(MIN_PPF, a.ppf));
  if (Math.abs(ppf - fs.pxPerFrame) > 1e-9) fs.setPrefs({ pxPerFrame: ppf });
  useFrames.setState({ scrollX: a.start + 0.5 });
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
