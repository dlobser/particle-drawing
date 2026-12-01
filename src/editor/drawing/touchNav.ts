/**
 * Touch in the viewport (spec: touch pans, zooms and rotates with two fingers; palm rejection ignores
 * touch while a pen is in range). The Viewport calls down/move/up first for every pointer event;
 * they return true when the event was consumed. One finger pans, two fingers pan + pinch-zoom +
 * twist-rotate around their centre. Pen events only refresh the "pen recently seen" clock.
 */
import { rotateViewAt, zoomViewAt, type FrameSize } from '../../engine/camera';
import { useEditor } from '../state/editorStore';
import { requestRender } from '../state/session';
import { drawingPrefs } from './drawingState';

type P2 = [number, number];

/** Touch is ignored this long after the last pen event (pen hovering counts). */
export const PALM_WINDOW_MS = 700;

export interface TwoFinger {
  dx: number;
  dy: number;
  /** Distance ratio new / old. */
  scale: number;
  /** Screen angle change (radians, y down). */
  angle: number;
  /** New centre. */
  cx: number;
  cy: number;
}

/** Pan / zoom / rotate from two fingers moving from (a0, b0) to (a1, b1). */
export function twoFingerDelta(a0: P2, b0: P2, a1: P2, b1: P2): TwoFinger {
  const c0: P2 = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2];
  const c1: P2 = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2];
  const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
  const d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
  let angle = Math.atan2(b1[1] - a1[1], b1[0] - a1[0]) - Math.atan2(b0[1] - a0[1], b0[0] - a0[0]);
  if (angle > Math.PI) angle -= 2 * Math.PI;
  if (angle < -Math.PI) angle += 2 * Math.PI;
  return { dx: c1[0] - c0[0], dy: c1[1] - c0[1], scale: d0 > 1e-6 ? d1 / d0 : 1, angle, cx: c1[0], cy: c1[1] };
}

const touches = new Map<number, P2>();
let lastPen = -Infinity;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function notePen(e: PointerEvent) {
  if (e.pointerType === 'pen') lastPen = now();
}

export const penRecentlySeen = () => now() - lastPen < PALM_WINDOW_MS;

export const touchNav = {
  down(e: PointerEvent, px: P2): boolean {
    notePen(e);
    if (e.pointerType !== 'touch' || !drawingPrefs().touchGestures) return false;
    if (drawingPrefs().palmRejection && penRecentlySeen()) return true; // palm: swallow
    touches.set(e.pointerId, px);
    return true;
  },
  move(e: PointerEvent, px: P2, size: FrameSize): boolean {
    notePen(e);
    if (e.pointerType !== 'touch' || !drawingPrefs().touchGestures) return false;
    const prev = touches.get(e.pointerId);
    if (!prev) return true;
    const ids = [...touches.keys()];
    if (ids.length === 1) {
      touches.set(e.pointerId, px);
      useEditor.getState().setView((v) => ({ ...v, panX: v.panX + px[0] - prev[0], panY: v.panY + px[1] - prev[1] }));
      requestRender();
      return true;
    }
    // two (or more) fingers: the first two drive the gesture
    const [ia, ib] = ids;
    if (e.pointerId !== ia && e.pointerId !== ib) return true;
    const a0 = touches.get(ia)!, b0 = touches.get(ib)!;
    touches.set(e.pointerId, px);
    const a1 = touches.get(ia)!, b1 = touches.get(ib)!;
    const g = twoFingerDelta(a0, b0, a1, b1);
    useEditor.getState().setView((v) => {
      let n = { ...v, panX: v.panX + g.dx, panY: v.panY + g.dy };
      if (Math.abs(g.scale - 1) > 1e-4) n = zoomViewAt(n, g.scale, g.cx, g.cy, size);
      if (Math.abs(g.angle) > 1e-5) n = rotateViewAt(n, -g.angle, g.cx, g.cy, size);
      return n;
    });
    requestRender();
    return true;
  },
  up(e: PointerEvent): boolean {
    notePen(e);
    if (e.pointerType !== 'touch') return false;
    const had = touches.delete(e.pointerId);
    return had || drawingPrefs().touchGestures;
  },
};
