/**
 * Time view zoom maths (pure, no DOM): limits, zoom about a point, the range bar's visible range,
 * and the wheel mapping shared by every Timeline tab (Frames, Dope sheet, Curves, Audio).
 *
 * The view is `scrollX` (first visible frame at x = 0 of the time area, Frames-tab cell space) and
 * `ppf` (pixels per frame). The key views use the same numbers offset by half a cell, which does not
 * change any of the maths here.
 */

/** Most zoomed in: about this many pixels per frame. */
export const ZOOM_MAX_PPF = 80;
/** Fallback lower bound when the time area width is not known yet. */
export const ZOOM_FALLBACK_MIN_PPF = 0.5;

export interface TimeViewState {
  scrollX: number;
  ppf: number;
}

/** Zoom limits for a project of `frames` frames shown in a time area `viewW` px wide. */
export function zoomLimits(frames: number, viewW: number): { min: number; max: number } {
  const fit = viewW > 0 && frames > 0 ? viewW / frames : ZOOM_FALLBACK_MIN_PPF;
  const min = Math.min(fit, ZOOM_MAX_PPF);
  return { min, max: ZOOM_MAX_PPF };
}

/** Clamp a view: zoom within the limits, scroll within [0, frames - visible] (0 when it all fits). */
export function clampView(v: TimeViewState, frames: number, viewW: number): TimeViewState {
  const { min, max } = zoomLimits(frames, viewW);
  const ppf = Math.min(max, Math.max(min, v.ppf));
  if (!(viewW > 0)) return { ppf, scrollX: Math.max(0, v.scrollX) };
  const visible = viewW / ppf;
  const maxScroll = Math.max(0, frames - visible);
  return { ppf, scrollX: Math.min(maxScroll, Math.max(0, v.scrollX)) };
}

/** Zoom by `factor` keeping the frame under time-area x `x` under x (then clamped). */
export function zoomAt(v: TimeViewState, x: number, factor: number, frames: number, viewW: number): TimeViewState {
  const at = v.scrollX + x / v.ppf;
  const { min, max } = zoomLimits(frames, viewW);
  const ppf = Math.min(max, Math.max(min, v.ppf * factor));
  return clampView({ ppf, scrollX: at - x / ppf }, frames, viewW);
}

/** The whole project in view. */
export function fitView(frames: number, viewW: number): TimeViewState {
  return clampView({ scrollX: 0, ppf: viewW > 0 ? viewW / Math.max(1, frames) : ZOOM_FALLBACK_MIN_PPF }, frames, viewW);
}

/** Visible frame range [from, to) of a view. */
export function visibleRange(v: TimeViewState, viewW: number): { from: number; to: number } {
  return { from: v.scrollX, to: v.scrollX + Math.max(1, viewW) / v.ppf };
}

/**
 * A view showing [from, to) (range bar handles). `keep` names the end that must stay put when the
 * span hits a zoom limit.
 */
export function viewFromRange(from: number, to: number, frames: number, viewW: number, keep: 'from' | 'to' = 'from'): TimeViewState {
  const { min, max } = zoomLimits(frames, viewW);
  const w = Math.max(1, viewW);
  const span = Math.min(w / min, Math.max(w / max, to - from));
  const start = keep === 'from' ? from : to - span;
  return clampView({ scrollX: start, ppf: w / span }, frames, viewW);
}

// ---------------------------------------------------------------- wheel mapping

export type WheelArea = 'time' | 'rows';
export type WheelTab = 'frames' | 'dopesheet' | 'curves' | 'audio';
export type WheelAction =
  | { kind: 'zoomTime'; factor: number }
  | { kind: 'zoomValue'; factor: number }
  | { kind: 'panTime'; frames: number }
  | { kind: 'scrollRows' }
  | { kind: 'none' };

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey?: boolean;
  shiftKey: boolean;
  altKey?: boolean;
}

/** Wheel deltas in pixels (line / page modes scaled). */
export function wheelPixels(e: WheelLike, pageH = 600): { dx: number; dy: number } {
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? pageH : 1;
  return { dx: e.deltaX * k, dy: e.deltaY * k };
}

/**
 * The Timeline wheel mapping (one table for every tab):
 * - time area: wheel = zoom time at the cursor; Shift+wheel or a sideways swipe = pan time;
 *   Ctrl+wheel (also a trackpad pinch) = zoom time, except in Curves where it zooms values.
 * - left column (layer / row names): scroll rows (left to the browser / the panel's own handler).
 */
export function wheelAction(e: WheelLike, area: WheelArea, tab: WheelTab, ppf: number): WheelAction {
  if (area === 'rows') return { kind: 'scrollRows' };
  const { dx, dy } = wheelPixels(e);
  const ctrl = e.ctrlKey || !!e.metaKey;
  if (e.shiftKey) {
    // Shift+wheel: most mice send deltaY, some browsers turn it into deltaX
    const d = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
    return { kind: 'panTime', frames: d / ppf };
  }
  if (!ctrl && Math.abs(dx) > Math.abs(dy)) return { kind: 'panTime', frames: dx / ppf };
  if (dy === 0) return { kind: 'none' };
  // pinch gestures arrive as small ctrl+wheel deltas: make those more sensitive (a mouse notch is ~100)
  const factor = Math.exp(-dy * (ctrl && Math.abs(dy) < 50 ? 0.01 : 0.0015));
  if (ctrl && tab === 'curves') return { kind: 'zoomValue', factor };
  return { kind: 'zoomTime', factor };
}
