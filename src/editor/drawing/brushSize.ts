/**
 * [ and ] brush size keys: step the size of whatever the active tool paints with (brush width, eraser
 * radius, smear radius) by about 10% per press, and flash the new size (status strip + a ring on the
 * canvas for about a second, drawn by the tool's overlay).
 */
import { requestRender } from '../state/session';

/** Multiplicative step (~10%), rounded to 0.1 below 10 and to 1 from 10 up; always moves at least one notch. */
export function stepSize(v: number, dir: 1 | -1, min: number, max: number): number {
  const cur = Number.isFinite(v) && v > 0 ? v : min;
  const raw = dir > 0 ? cur * 1.1 : cur / 1.1;
  const q = (x: number) => (x < 10 ? 0.1 : 1);
  let r = Math.round(raw / q(raw)) * q(raw);
  if (dir > 0 && r <= cur) r = cur + q(cur);
  if (dir < 0 && r >= cur) r = cur - q(cur - 1e-9);
  r = Math.round(r * 10) / 10;
  return Math.min(max, Math.max(min, r));
}

/** Ring flash after a size change: until (performance.now() ms) and the label drawn next to it. */
export const sizeFlash = { until: 0, label: '' };

export function flashSize(label: string): void {
  sizeFlash.until = performance.now() + 1000;
  sizeFlash.label = label;
  requestRender();
  setTimeout(requestRender, 1050);
}

export const sizeFlashActive = () => performance.now() < sizeFlash.until;

/**
 * Draw the size ring: at the pointer, or (pointer off the canvas) at the canvas centre while a flash is
 * active. While flashing the ring is bolder and labelled. Returns false when nothing was drawn.
 */
export function drawSizeRing(g: CanvasRenderingContext2D, pointer: [number, number] | null, r: number, color: string, dash?: number[]): boolean {
  const flashing = sizeFlashActive();
  const at = pointer ?? (flashing ? [g.canvas.width / 2, g.canvas.height / 2] as [number, number] : null);
  if (!at) return false;
  const dpr = window.devicePixelRatio || 1;
  g.save();
  if (flashing) {
    g.lineWidth = 3 * dpr;
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.beginPath();
    g.arc(at[0], at[1], r, 0, Math.PI * 2);
    g.stroke();
  }
  g.lineWidth = (flashing ? 1.5 : 1) * dpr;
  g.strokeStyle = flashing ? 'rgba(255,255,255,0.95)' : color;
  if (dash && !flashing) g.setLineDash(dash);
  g.beginPath();
  g.arc(at[0], at[1], r, 0, Math.PI * 2);
  g.stroke();
  if (flashing && sizeFlash.label) {
    g.setLineDash([]);
    g.font = `${12 * dpr}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.lineWidth = 3 * dpr;
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.strokeText(sizeFlash.label, at[0], at[1] - r - 4 * dpr);
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.fillText(sizeFlash.label, at[0], at[1] - r - 4 * dpr);
  }
  g.restore();
  return true;
}
