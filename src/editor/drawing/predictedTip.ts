/**
 * Predicted tip (spec: getPredictedEvents draws a short provisional tip replaced by real data): the
 * brush records the last real pen position and the browser's predicted positions (canvas px); the
 * overlay draws them as a thin line in the ink colour until the next real event replaces them.
 */
import { useEditor } from '../state/editorStore';
import { drawingPrefs } from './drawingState';

let last: [number, number] | null = null;
let predicted: [number, number][] = [];

export const predictedTip = {
  update(e: PointerEvent, toPx: (e: PointerEvent) => [number, number]): void {
    if (!drawingPrefs().predictedTip) return this.clear();
    last = toPx(e);
    const ev = typeof e.getPredictedEvents === 'function' ? e.getPredictedEvents() : [];
    predicted = ev.map((p) => toPx(p));
  },
  clear(): void {
    last = null;
    predicted = [];
  },
  draw(g: CanvasRenderingContext2D, widthPx: number): void {
    if (!last || !predicted.length) return;
    const c = useEditor.getState().brush.color;
    g.save();
    g.strokeStyle = `rgba(${c.slice(0, 3).map((v) => Math.round(v * 255)).join(',')},0.55)`;
    g.lineWidth = Math.max(1, widthPx);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(last[0], last[1]);
    for (const p of predicted) g.lineTo(p[0], p[1]);
    g.stroke();
    g.restore();
  },
};
