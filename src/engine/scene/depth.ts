/**
 * Depth maths (spec "space": depth move with size compensation, re-parenting) and the draw-order
 * key used by layers set to sort by depth. Pure functions, float64.
 */
import type { Transform, Vec3 } from '../../core/types';
import { dot, getTranslation, len, m4, m4inv, m4mul, matrixToTransform, normalize, sub, transformPoint, type M4 } from './xform';

export interface DepthMoveCamera {
  /** Camera world matrix (looks down local -Z). */
  world: ArrayLike<number>;
  projection: 'perspective' | 'orthographic';
}

/**
 * New world matrix for a surface moved in depth so its pivot sits at `newDistance` from the camera.
 * Perspective + compensate: scale about the camera position by newDistance / oldDistance (nothing
 * changes on screen through that camera). Otherwise: plain move along the view ray (orthographic:
 * along the view axis) by the distance difference.
 * Distances are measured along the ray from the camera through the pivot.
 */
export function depthMoveWorld(world: ArrayLike<number>, pivotWorld: Vec3, cam: DepthMoveCamera, newDistance: number, compensate = true): M4 {
  const c = getTranslation(cam.world);
  const fwd = normalize([-cam.world[8], -cam.world[9], -cam.world[10]]);
  const out = m4();
  if (cam.projection === 'orthographic') {
    const old = dot(sub(pivotWorld, c), fwd);
    const d = newDistance - old;
    out[12] = fwd[0] * d;
    out[13] = fwd[1] * d;
    out[14] = fwd[2] * d;
    return m4mul(out, world);
  }
  const rel = sub(pivotWorld, c);
  const old = len(rel);
  if (old < 1e-9) return m4mul(out, world);
  if (compensate) {
    const k = Math.max(1e-6, newDistance) / old;
    // T(c) * S(k) * T(-c)
    out[0] = out[5] = out[10] = k;
    out[12] = c[0] * (1 - k);
    out[13] = c[1] * (1 - k);
    out[14] = c[2] * (1 - k);
  } else {
    const dir = normalize(rel);
    const d = newDistance - old;
    out[12] = dir[0] * d;
    out[13] = dir[1] * d;
    out[14] = dir[2] * d;
  }
  return m4mul(out, world);
}

/** Distance of a world point from the camera along the ray through it (perspective) or the view axis (ortho). */
export function depthOf(pointWorld: Vec3, cam: DepthMoveCamera): number {
  const c = getTranslation(cam.world);
  if (cam.projection === 'orthographic') return dot(sub(pointWorld, c), normalize([-cam.world[8], -cam.world[9], -cam.world[10]]));
  return len(sub(pointWorld, c));
}

/** Local transform giving `world` under `parentWorld` (keeps rotation order, pivot, Euler continuity). */
export function localFromWorld(world: ArrayLike<number>, parentWorld: ArrayLike<number> | null, like?: Transform): Transform {
  const local = parentWorld ? m4mul(m4inv(parentWorld), world) : world;
  return matrixToTransform(local, like);
}

/** Matrix taking points from one space to another: inverse(to) x from. */
export function reparentMatrix(fromWorld: ArrayLike<number>, toWorld: ArrayLike<number>): M4 {
  return m4mul(m4inv(toWorld), fromWorld);
}

/**
 * Re-express a flat array of xyz points (stride `stride`, xyz at `offset` inside each record)
 * with matrix m (p' = m p). Used for curve points (stride 3: anchor, in, out each a point) and
 * raw recordings (stride 8).
 */
export function transformPointArray(points: readonly number[], m: ArrayLike<number>, stride = 3, offset = 0): number[] {
  const out = points.slice();
  for (let i = offset; i + 2 < out.length; i += stride) {
    const q = transformPoint(m, [out[i], out[i + 1], out[i + 2]]);
    out[i] = q[0];
    out[i + 1] = q[1];
    out[i + 2] = q[2];
  }
  return out;
}

/** Spacing of the per-stroke normal offset used to keep stacked strokes on one surface in draw order. */
export const NORMAL_OFFSET_STEP = 1e-3;

/**
 * Sort key for "sort by depth" layers: camera-space depth of the stroke centre (bigger = further,
 * drawn first) minus a tiny per-stroke offset along the surface normal so strokes that share a
 * surface and a depth keep their draw order (later strokes win). Strokes are sorted back to front.
 */
export function depthSortKey(centreWorld: Vec3, cam: DepthMoveCamera, orderIndex: number): number {
  const c = getTranslation(cam.world);
  const fwd = normalize([-cam.world[8], -cam.world[9], -cam.world[10]]);
  return dot(sub(centreWorld, c), fwd) - orderIndex * NORMAL_OFFSET_STEP;
}

/**
 * Draw order for a view. There is no depth buffer: every layer draws painter-style. Layers with
 * `depthSort: 'depth'` have their strokes sorted back to front by depthSortKey (stable, ties keep
 * stroke order thanks to the per-stroke normal offset); other layers keep stroke order.
 * `centreOf` returns a stroke's local-space centre (e.g. its middle baked sample).
 */
export function orderStrokesForView<T extends { layer: object; layerIndex: number; model: ArrayLike<number> }>(
  strokes: readonly T[], cam: DepthMoveCamera, centreOf: (s: T) => Vec3,
): T[] {
  const sorted = (s: T) => (s.layer as { depthSort?: unknown }).depthSort === 'depth';
  if (!strokes.some(sorted)) return strokes as T[];
  const out: T[] = [];
  let i = 0;
  while (i < strokes.length) {
    let j = i;
    while (j < strokes.length && strokes[j].layerIndex === strokes[i].layerIndex) j++;
    const run = strokes.slice(i, j);
    if (sorted(strokes[i])) {
      const keyed = run.map((s, k) => ({ s, k, d: depthSortKey(transformPoint(s.model, centreOf(s)), cam, k) }));
      keyed.sort((a, b) => b.d - a.d || a.k - b.k);
      for (const x of keyed) out.push(x.s);
    } else out.push(...run);
    i = j;
  }
  return out;
}
