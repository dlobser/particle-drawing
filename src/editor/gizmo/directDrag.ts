/**
 * Pointer plumbing shared by the select and transform tools:
 *  - coalescing: at most one manipulator update per animation frame (the first move of a frame is
 *    applied at once, later ones in the same frame wait for the next animation frame), so a burst
 *    of pointer events never runs the document/engine work more than once per displayed frame;
 *  - direct manipulation: press on a selected (or newly picked) object and drag past a small
 *    threshold to move it on the camera-facing plane, without grabbing a gizmo handle.
 */
import type { GizmoMods, GizmoView } from './Gizmo';
import { selectionGizmo } from './selectionGizmo';

let pending: (() => void) | null = null;
let busyThisFrame = false;
let raf = 0;

function schedule() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const fn = pending;
    pending = null;
    busyThisFrame = false;
    if (fn) {
      fn();
      busyThisFrame = true;
      schedule();
    }
  });
}

/** Run `fn` now if nothing ran this frame, else keep only the latest `fn` for the next frame. */
export function coalesce(fn: () => void) {
  if (!busyThisFrame) {
    busyThisFrame = true;
    fn();
    schedule();
    return;
  }
  pending = fn;
  schedule();
}

/** Apply a waiting update now (pointer up, cancel). */
export function flushCoalesced() {
  const fn = pending;
  pending = null;
  fn?.();
}

/** Drop a waiting update (Escape). */
export function dropCoalesced() {
  pending = null;
}

/** Device pixels a press must travel before it becomes a drag. */
export const DRAG_THRESHOLD_PX = 4;

interface Armed {
  x: number;
  y: number;
  view: GizmoView;
  mods: GizmoMods;
}
let armed: Armed | null = null;

/** Remember a press on a selected object; the drag starts once the pointer moves far enough. */
export function armDirectDrag(x: number, y: number, view: GizmoView, mods: GizmoMods = {}) {
  armed = { x, y, view, mods };
}

export function disarmDirectDrag() {
  armed = null;
}

export const directDragArmed = () => armed !== null;

/**
 * Pointer move while armed: start the free move at the press point once past the threshold.
 * Returns true when the manipulator is (now) dragging.
 */
export function maybeStartDirectDrag(x: number, y: number): boolean {
  if (selectionGizmo.dragging) return true;
  if (!armed) return false;
  const dpr = globalThis.devicePixelRatio || 1;
  if (Math.hypot(x - armed.x, y - armed.y) < DRAG_THRESHOLD_PX * dpr) return false;
  const a = armed;
  armed = null;
  return selectionGizmo.dragFree(a.x, a.y, a.view, a.mods);
}
