/**
 * Pure drag maths for the manipulator (no DOM). World-space, float64.
 */
import type { Vec3 } from '../../core/types';
import type { Ray } from '../../engine/camera';
import { add, cross, dot, len, normalize, scale, sub } from '../../engine/scene/xform';

/** Parameter along an axis line (origin + s * axis) closest to a ray. Null when nearly parallel. */
export function axisParam(ray: Ray, origin: Vec3, axis: Vec3): number | null {
  const a = normalize(axis);
  const d = ray.dir;
  const w0 = sub(origin, ray.origin);
  const b = dot(a, d);
  const denom = 1 - b * b;
  if (denom < 1e-6) return null;
  // minimise |origin + s a - (ray.origin + t d)|
  const dd = dot(a, w0), e = dot(d, w0);
  return (b * e - dd) / denom;
}

/**
 * Parameter along an axis line (origin + s * axis) whose on-screen projection is the foot of the
 * pointer on the projected line, so the grabbed point of an axis handle stays exactly under the
 * pointer (closest approach of the pointer ray drifts under perspective at oblique angles).
 * `project` maps a world point to canvas px (null behind the camera), `rayAt` a canvas pixel to
 * its world ray. Falls back to the ray's closest approach when the axis points at the camera.
 */
export function axisParamScreen(
  px: number,
  py: number,
  origin: Vec3,
  axis: Vec3,
  span: number,
  project: (p: Vec3) => ArrayLike<number> | null,
  rayAt: (x: number, y: number) => Ray,
): number | null {
  const a = normalize(axis);
  const A = project(origin), B = project(add(origin, scale(a, span)));
  if (A && B) {
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const l2 = dx * dx + dy * dy;
    if (l2 > 16) {
      const u = ((px - A[0]) * dx + (py - A[1]) * dy) / l2;
      const s = axisParam(rayAt(A[0] + dx * u, A[1] + dy * u), origin, a);
      if (s !== null) return s;
    }
  }
  return axisParam(rayAt(px, py), origin, a);
}

/** Ray / plane intersection point (null when parallel or behind). */
export function rayPlane(ray: Ray, origin: Vec3, normal: Vec3): Vec3 | null {
  const n = normalize(normal);
  const den = dot(n, ray.dir);
  if (Math.abs(den) < 1e-9) return null;
  const t = dot(sub(origin, ray.origin), n) / den;
  if (t < 0) return null;
  return add(ray.origin, scale(ray.dir, t));
}

/** Signed angle (radians) from a to b about axis n (a, b need not be unit or perpendicular). */
export function signedAngle(a: Vec3, b: Vec3, n: Vec3): number {
  const an = normalize(n);
  const pa = sub(a, scale(an, dot(a, an)));
  const pb = sub(b, scale(an, dot(b, an)));
  if (len(pa) < 1e-12 || len(pb) < 1e-12) return 0;
  return Math.atan2(dot(cross(pa, pb), an), dot(pa, pb));
}

export const snapTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);

/** Row-major rotation about a unit axis. */
export function axisAngleMat(axis: Vec3, angle: number): [[number, number, number], [number, number, number], [number, number, number]] {
  const [x, y, z] = normalize(axis);
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

/** Keep only the largest component of a vector in the basis `axes` (Shift constrain). */
export function constrainToDominant(delta: Vec3, axes: [Vec3, Vec3, Vec3]): Vec3 {
  let best = 0, bestV = 0;
  for (let k = 0; k < 3; k++) {
    const v = dot(delta, axes[k]);
    if (Math.abs(v) > Math.abs(bestV)) {
      best = k;
      bestV = v;
    }
  }
  return scale(axes[best], bestV);
}

/** Distance from a 2D point to a 2D segment. */
export function distSeg2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export function pointInPoly2(px: number, py: number, pts: number[]): boolean {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
  }
  return inside;
}
