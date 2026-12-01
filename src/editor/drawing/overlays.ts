/**
 * Never-rendered viewport overlays for drawing: the reference image/video (reference.ts) and guides
 * (grid, action-safe / title-safe frames, thirds). Drawn on the 2D overlay canvas in project-frame
 * pixels, mapped onto the render gate under the current 2D view. Exports never see them.
 */
import type { FrameView } from '../../engine';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { gateRect } from '../viewport3d/overlay';
import { drawingPrefs } from './drawingState';
import { referenceMedia, referenceOf, syncReferenceVideo } from './reference';

/** Safe areas as fractions of the frame (broadcast convention). */
export const ACTION_SAFE = 0.9;
export const TITLE_SAFE = 0.8;

/** Set the context transform so (0,0)-(W,H) frame px map to the gate; returns frame px per canvas px. */
function toFrame(g: CanvasRenderingContext2D, fv: FrameView): number {
  const [tl, tr, , bl] = gateRect(fv);
  const W = fv.size.frameW, H = fv.size.frameH;
  const ex = [(tr[0] - tl[0]) / W, (tr[1] - tl[1]) / W];
  const ey = [(bl[0] - tl[0]) / H, (bl[1] - tl[1]) / H];
  g.setTransform(ex[0], ex[1], ey[0], ey[1], tl[0], tl[1]);
  return 1 / Math.max(1e-9, Math.hypot(ex[0], ex[1]));
}

function drawReference(g: CanvasRenderingContext2D, fv: FrameView) {
  const doc = docStore.doc;
  const ref = referenceOf(doc);
  if (!ref || ref.visible === false) return;
  const m = referenceMedia(doc);
  if (!m) return;
  if (m.video) syncReferenceVideo(m.el as HTMLVideoElement, useEditor.getState().frame, doc.settings.fps, ref.offset ?? 0);
  if (!m.ready) return;
  const W = fv.size.frameW, H = fv.size.frameH;
  const iw = m.video ? (m.el as HTMLVideoElement).videoWidth : (m.el as HTMLImageElement).naturalWidth;
  const ih = m.video ? (m.el as HTMLVideoElement).videoHeight : (m.el as HTMLImageElement).naturalHeight;
  if (!iw || !ih) return;
  // fit inside the frame, centred
  const k = Math.min(W / iw, H / ih);
  const w = iw * k, h = ih * k;
  g.save();
  toFrame(g, fv);
  g.globalAlpha = Math.min(1, Math.max(0, ref.opacity ?? 0.5));
  g.drawImage(m.el, (W - w) / 2, (H - h) / 2, w, h);
  g.restore();
}

function drawGuides(g: CanvasRenderingContext2D, fv: FrameView) {
  const gp = drawingPrefs().guides;
  if (!gp.grid && !gp.safe && !gp.thirds) return;
  const W = fv.size.frameW, H = fv.size.frameH;
  g.save();
  const px = toFrame(g, fv) * (window.devicePixelRatio || 1);
  g.lineWidth = px;
  if (gp.grid && gp.gridSize > 0) {
    const step = gp.gridSize;
    if (step / px >= 4) {
      g.strokeStyle = 'rgba(120,140,170,0.35)';
      g.beginPath();
      for (let x = W / 2 - Math.floor(W / 2 / step) * step; x <= W; x += step) {
        g.moveTo(x, 0);
        g.lineTo(x, H);
      }
      for (let y = H / 2 - Math.floor(H / 2 / step) * step; y <= H; y += step) {
        g.moveTo(0, y);
        g.lineTo(W, y);
      }
      g.stroke();
    }
  }
  if (gp.thirds) {
    g.strokeStyle = 'rgba(255,200,80,0.6)';
    g.beginPath();
    for (const f of [1 / 3, 2 / 3]) {
      g.moveTo(W * f, 0);
      g.lineTo(W * f, H);
      g.moveTo(0, H * f);
      g.lineTo(W, H * f);
    }
    g.stroke();
  }
  if (gp.safe) {
    for (const [f, c] of [[ACTION_SAFE, 'rgba(80,200,255,0.8)'], [TITLE_SAFE, 'rgba(255,120,200,0.8)']] as const) {
      g.strokeStyle = c;
      g.setLineDash([6 * px, 4 * px]);
      g.strokeRect((W * (1 - f)) / 2, (H * (1 - f)) / 2, W * f, H * f);
    }
    g.setLineDash([]);
    // centre cross
    g.strokeStyle = 'rgba(80,200,255,0.8)';
    g.beginPath();
    g.moveTo(W / 2 - 12 * px, H / 2);
    g.lineTo(W / 2 + 12 * px, H / 2);
    g.moveTo(W / 2, H / 2 - 12 * px);
    g.lineTo(W / 2, H / 2 + 12 * px);
    g.stroke();
  }
  g.restore();
}

/** Called by the viewport's overlay pass (after the pane overlay, before the tool overlay). */
export function drawDrawingOverlays(g: CanvasRenderingContext2D, fv: FrameView): void {
  try {
    drawReference(g, fv);
    drawGuides(g, fv);
  } catch (err) {
    console.warn('[overlays]', err);
  }
}
