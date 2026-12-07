/**
 * Bucket containment (pure): which stroke outline encloses a canvas point, and which outlines sit
 * inside it. Outlines are canvas-pixel polylines ([x, y, w] per point, engine.strokeOutline); every
 * outline counts as closed (an open stroke closes with a straight line between its ends), even-odd.
 * Screen space is enough: a projection keeps "inside" for strokes on one plane.
 */
import { pointInContours, ringArea } from '../../curves/fillTriangulate';

export interface Outline {
  id: string;
  /** Canvas px, 3 numbers per point (x, y, anything). */
  pts: ArrayLike<number>;
}

function ring2(pts: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < pts.length; i += 3) out.push(pts[i], pts[i + 1]);
  return out;
}

/** Innermost (smallest enclosed area) outline containing the point, or null. */
export function innermostContaining(outlines: Outline[], x: number, y: number): Outline | null {
  let best: Outline | null = null;
  let bestArea = Infinity;
  for (const o of outlines) {
    const r = ring2(o.pts);
    if (r.length < 6 || !pointInContours(x, y, [r])) continue;
    const a = Math.abs(ringArea(r));
    if (a < bestArea) {
      bestArea = a;
      best = o;
    }
  }
  return best;
}

/** True when every point of `inner` is inside `outer` (even-odd). */
export function outlineInside(inner: ArrayLike<number>, outer: ArrayLike<number>): boolean {
  const ro = ring2(outer);
  if (ro.length < 6) return false;
  const ri = ring2(inner);
  if (ri.length < 4) return false;
  for (let i = 0; i < ri.length; i += 2) if (!pointInContours(ri[i], ri[i + 1], [ro])) return false;
  return true;
}

/**
 * Outlines that lie inside `boundary` and do not contain the click point, outermost only (an outline
 * inside another enclosed one is left out): the holes a paint bucket leaves, like separate regions.
 */
export function enclosedHoles(outlines: Outline[], boundary: Outline, x: number, y: number): Outline[] {
  const inside = outlines.filter((o) => o.id !== boundary.id && outlineInside(o.pts, boundary.pts) && !pointInContours(x, y, [ring2(o.pts)]));
  return inside.filter((o) => !inside.some((p) => p !== o && outlineInside(o.pts, p.pts)));
}
