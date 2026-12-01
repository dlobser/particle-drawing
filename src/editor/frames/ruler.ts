/**
 * Reusable time-ruler and playhead drawing for canvas timelines (Frames panel; any other timeline
 * can use it). Coordinates: x = (frame - scrollX) * pxPerFrame, frame cells are pxPerFrame wide.
 */
import { formatFrame, type TimeDisplay } from './framesState';

export interface TimeAxis {
  /** First visible frame (may be fractional). */
  scrollX: number;
  pxPerFrame: number;
}

export const frameToX = (a: TimeAxis, f: number) => (f - a.scrollX) * a.pxPerFrame;
export const xToFrame = (a: TimeAxis, x: number) => Math.floor(x / a.pxPerFrame + a.scrollX);

/** Label step in frames so labels are at least `minPx` apart (1, 2, 5, 10, fps multiples...). */
export function labelStep(pxPerFrame: number, fps: number, minPx = 44): number {
  const cands = [1, 2, 5, 10, Math.round(fps / 2), Math.round(fps), Math.round(fps) * 2, Math.round(fps) * 5, Math.round(fps) * 10, Math.round(fps) * 30, Math.round(fps) * 60]
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  return cands.find((c) => c * pxPerFrame >= minPx) ?? cands[cands.length - 1];
}

export interface RulerMarker {
  frame: number;
  label?: string;
  color?: string;
  length?: number;
}

export interface RulerOptions {
  width: number;
  height: number;
  axis: TimeAxis;
  frames: number;
  fps: number;
  current: number;
  startNumber?: number;
  display?: TimeDisplay;
  rangeIn?: number;
  rangeOut?: number;
  markers?: RulerMarker[];
  colors?: Partial<typeof RULER_COLORS>;
}

export const RULER_COLORS = {
  bg: '#24262b',
  tick: '#5a5f69',
  text: '#aab0bb',
  outside: 'rgba(0,0,0,0.35)',
  range: 'rgba(90,150,255,0.18)',
  mark: '#6aa0ff',
  playhead: '#ff5a4f',
};

export function drawRuler(g: CanvasRenderingContext2D, o: RulerOptions): void {
  const c = { ...RULER_COLORS, ...(o.colors ?? {}) };
  const { width: w, height: h, axis } = o;
  g.fillStyle = c.bg;
  g.fillRect(0, 0, w, h);
  const first = Math.max(0, Math.floor(axis.scrollX));
  const last = Math.min(o.frames - 1, Math.ceil(axis.scrollX + w / axis.pxPerFrame));
  // out-of-project shading
  const endX = frameToX(axis, o.frames);
  if (endX < w) {
    g.fillStyle = c.outside;
    g.fillRect(endX, 0, w - endX, h);
  }
  // in/out range
  if (o.rangeIn !== undefined || o.rangeOut !== undefined) {
    const a = frameToX(axis, o.rangeIn ?? 0);
    const b = frameToX(axis, (o.rangeOut ?? o.frames - 1) + 1);
    g.fillStyle = c.range;
    g.fillRect(a, 0, b - a, h);
    g.fillStyle = c.mark;
    if (o.rangeIn !== undefined) {
      g.fillRect(a, 0, 2, h);
      g.fillRect(a, h - 2, 6, 2);
    }
    if (o.rangeOut !== undefined) {
      g.fillRect(b - 2, 0, 2, h);
      g.fillRect(b - 6, h - 2, 6, 2);
    }
  }
  // ticks and labels
  const step = labelStep(axis.pxPerFrame, o.fps);
  g.font = '10px system-ui, sans-serif';
  g.textBaseline = 'top';
  for (let f = first; f <= last; f++) {
    const x = Math.round(frameToX(axis, f)) + 0.5;
    const major = f % step === 0;
    if (!major && axis.pxPerFrame < 4) continue;
    g.strokeStyle = c.tick;
    g.beginPath();
    g.moveTo(x, major ? h * 0.45 : h * 0.72);
    g.lineTo(x, h);
    g.stroke();
    if (major) {
      g.fillStyle = c.text;
      g.fillText(formatFrame(f, o.fps, o.display ?? 'frames', o.startNumber ?? 0), x + 3, 2);
    }
  }
  // markers (and scene ranges)
  for (const m of o.markers ?? []) {
    const x = frameToX(axis, m.frame);
    if (x < -200 || x > w + 10) continue;
    g.fillStyle = m.color ?? '#f0b030';
    if (m.length) {
      g.globalAlpha = 0.25;
      g.fillRect(x, h - 5, m.length * axis.pxPerFrame, 5);
      g.globalAlpha = 1;
    }
    g.beginPath();
    g.moveTo(x, h - 9);
    g.lineTo(x + 6, h - 9);
    g.lineTo(x + 3, h - 3);
    g.closePath();
    g.fill();
    if (m.label) {
      g.fillStyle = c.text;
      g.fillText(m.label, x + 8, h - 14);
    }
  }
  drawPlayhead(g, axis, o.current, h, c.playhead, true);
}

/** Current-frame marker: a filled cell outline in the ruler (`head`) or a line through rows. */
export function drawPlayhead(g: CanvasRenderingContext2D, axis: TimeAxis, frame: number, height: number, color = RULER_COLORS.playhead, head = false): void {
  const x = frameToX(axis, frame);
  const w = Math.max(2, axis.pxPerFrame);
  g.fillStyle = color;
  if (head) {
    g.globalAlpha = 0.35;
    g.fillRect(x, 0, w, height);
    g.globalAlpha = 1;
  }
  g.fillRect(Math.round(x + w / 2) - 1, 0, 2, height);
}
