/**
 * Pointer plumbing shared by the select and transform tools:
 *  - coalescing: at most one manipulator update per animation frame (the first move of a frame is
 *    applied at once, later ones in the same frame wait for the next animation frame), so a burst
 *    of pointer events never runs the document/engine work more than once per displayed frame;
 *  - direct manipulation: press on a selected (or newly picked) object and drag past a small
 *    threshold to move it on the camera-facing plane, without grabbing a gizmo handle.
 */
import type { GizmoMods, GizmoView } from './Gizmo';
import { selectionGizmo, selectionGrabPoint } from './selectionGizmo';

export { coalesce, dropCoalesced, flushCoalesced } from './coalesce';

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
  // slide on the camera-facing plane through the point pressed on, so it stays under the pointer
  return selectionGizmo.dragFree(a.x, a.y, a.view, a.mods, selectionGrabPoint(a.x, a.y, a.view));
}
