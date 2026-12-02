/**
 * Predicted tip (spec: getPredictedEvents draws a short provisional tip replaced by real data). Overlay
 * only, never geometry. Browser predictions for pens can jump around, so the tip is:
 *  - anchored at the end of the drawn stroke (the last accepted, filtered pen position), not the raw pen;
 *  - one segment to the furthest prediction, clamped to a short length (`maxPx`);
 *  - dropped when it turns more than 60 degrees away from the recent direction of travel, when the pen
 *    is barely moving, or when the stabiliser is on (the stroke trails the pen, a prediction would jump);
 *  - replaced on every real event and cleared at pen-up.
 */
import { useEditor } from '../state/editorStore';
import { drawingPrefs } from './drawingState';

type P2 = [number, number];

let tip: [P2, P2] | null = null;

/** Pure clamp of a prediction (exported for tests). Returns the tip end or null. */
export function clampPrediction(anchor: P2, prev: P2 | null, predicted: P2, maxPx: number): P2 | null {
  const dx = predicted[0] - anchor[0], dy = predicted[1] - anchor[1];
  const d = Math.hypot(dx, dy);
  if (!(d > 0.5) || !prev) return null;
  const mx = anchor[0] - prev[0], my = anchor[1] - prev[1];
  const m = Math.hypot(mx, my);
  if (m < 0.5) return null;
  if ((dx * mx + dy * my) / (d * m) < 0.5) return null; // > 60 degrees off the direction of travel
  const k = Math.min(1, maxPx / d);
  return [anchor[0] + dx * k, anchor[1] + dy * k];
}

export const predictedTip = {
  /**
   * @param anchor end of the drawn stroke (canvas px), prev a point a little before it
   * @param maxPx longest tip drawn (canvas px)
   */
  update(e: PointerEvent, toPx: (e: PointerEvent) => P2, anchor: P2 | null, prev: P2 | null, maxPx: number): void {
    const prefs = drawingPrefs();
    if (!prefs.predictedTip || prefs.stabiliser !== 'off' || !anchor) return this.clear();
    const ev = typeof e.getPredictedEvents === 'function' ? e.getPredictedEvents() : [];
    if (!ev.length) return this.clear();
    const end = clampPrediction(anchor, prev, toPx(ev[ev.length - 1]), maxPx);
    tip = end ? [anchor, end] : null;
  },
  clear(): void {
    tip = null;
  },
  draw(g: CanvasRenderingContext2D, widthPx: number): void {
    if (!tip) return;
    const c = useEditor.getState().brush.color;
    g.save();
    g.strokeStyle = `rgba(${c.slice(0, 3).map((v) => Math.round(v * 255)).join(',')},0.55)`;
    g.lineWidth = Math.max(1, widthPx);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(tip[0][0], tip[0][1]);
    g.lineTo(tip[1][0], tip[1][1]);
    g.stroke();
    g.restore();
  },
};
