/**
 * Drawing surfaces as maths (spec "space"). No mesh: the pen ray is transformed into the surface's
 * local space with the inverse world matrix and intersected with a unit shape analytically, so
 * non-uniform scale and any rotation come free from the matrix.
 *
 *   plane     z = 0                       (infinite)
 *   sphere    x^2 + y^2 + z^2 = 1         outside = nearest hit, inside = far hit
 *   cylinder  x^2 + z^2 = 1, |y| <= h     outside/inside, extent infinite | open | capped
 *
 * Every shape implements SurfaceShape: intersect(ray) -> { point, normal, uv } | null,
 * project(point) -> point, frame(point) -> { tangentU, tangentV, normal }. New surface types only
 * need these (plus closestToRay for the silhouette fallback, which has a generic default).
 */
import type { SceneNode, Vec3 } from '../../core/types';
import { cross, dot, m4inv, normalize, transformDir, transformNormal, transformPoint } from './xform';
import { MeshShape } from './mesh/shape';

export interface LocalRay {
  origin: Vec3;
  /** Not necessarily unit length (a world ray transformed by a scaled inverse). */
  dir: Vec3;
}

export interface SurfaceHit {
  /** Surface-local point. */
  point: Vec3;
  /** Surface-local unit normal (points toward the drawing side). */
  normal: Vec3;
  uv: [number, number];
  /** Ray parameter (same scale as the ray's dir). */
  t: number;
  /** True when the ray missed and the closest silhouette point was used. */
  silhouette?: boolean;
}

export interface SurfaceFrame {
  tangentU: Vec3;
  tangentV: Vec3;
  normal: Vec3;
}

export interface SurfaceShape {
  readonly kind: string;
  intersect(ray: LocalRay): SurfaceHit | null;
  project(p: Vec3): Vec3;
  frame(p: Vec3): SurfaceFrame;
  /** Closest surface point to a ray that missed (continues strokes along the silhouette). */
  closestToRay(ray: LocalRay): SurfaceHit | null;
}

export type SurfaceSide = 'outside' | 'inside';
export type CylinderExtent = 'infinite' | 'open' | 'capped';

/** Surface node fields used by the shapes (all optional in the file; defaults below). */
export interface SurfaceParams {
  shape: 'plane' | 'sphere' | 'cylinder' | string;
  side?: SurfaceSide;
  extent?: CylinderExtent;
  /** Cylinder half height in local units (before scale). */
  halfHeight?: number;
}

const TAU = Math.PI * 2;

function frameFromNormal(n: Vec3, upHint: Vec3 = [0, 1, 0]): SurfaceFrame {
  let u = cross(upHint, n);
  if (Math.hypot(...u) < 1e-9) u = cross([1, 0, 0], n);
  u = normalize(u);
  const v = cross(n, u);
  return { tangentU: u, tangentV: v, normal: n };
}

/** Point on a ray closest to a point (parameter). */
function closestT(ray: LocalRay, p: Vec3): number {
  const dd = dot(ray.dir, ray.dir) || 1;
  return dot([p[0] - ray.origin[0], p[1] - ray.origin[1], p[2] - ray.origin[2]], ray.dir) / dd;
}

const at = (ray: LocalRay, t: number): Vec3 => [ray.origin[0] + ray.dir[0] * t, ray.origin[1] + ray.dir[1] * t, ray.origin[2] + ray.dir[2] * t];

export class PlaneShape implements SurfaceShape {
  readonly kind = 'plane';
  intersect(ray: LocalRay): SurfaceHit | null {
    if (Math.abs(ray.dir[2]) < 1e-12) return null;
    const t = -ray.origin[2] / ray.dir[2];
    if (t < 0) return null;
    const p = at(ray, t);
    p[2] = 0;
    return { point: p, normal: [0, 0, 1], uv: [p[0], p[1]], t };
  }
  project(p: Vec3): Vec3 {
    return [p[0], p[1], 0];
  }
  frame(): SurfaceFrame {
    return { tangentU: [1, 0, 0], tangentV: [0, 1, 0], normal: [0, 0, 1] };
  }
  closestToRay(): SurfaceHit | null {
    return null; // a plane seen edge-on or from behind has no useful silhouette
  }
}

export class SphereShape implements SurfaceShape {
  readonly kind = 'sphere';
  constructor(readonly side: SurfaceSide = 'outside') {}
  intersect(ray: LocalRay): SurfaceHit | null {
    const o = ray.origin, d = ray.dir;
    const a = dot(d, d), b = 2 * dot(o, d), c = dot(o, o) - 1;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a < 1e-30) return null;
    const sq = Math.sqrt(disc);
    const t0 = (-b - sq) / (2 * a), t1 = (-b + sq) / (2 * a);
    let t: number;
    if (this.side === 'inside') t = t1;
    else t = t0 >= 0 ? t0 : t1;
    if (t < 0) return null;
    return this.hitAt(at(ray, t), t);
  }
  private hitAt(p: Vec3, t: number, silhouette = false): SurfaceHit {
    const q = normalize(p);
    return { point: q, normal: this.frame(q).normal, uv: sphereUv(q), t, silhouette };
  }
  project(p: Vec3): Vec3 {
    const n = normalize(p);
    return n[0] === 0 && n[1] === 0 && n[2] === 0 ? [0, 0, 1] : n;
  }
  frame(p: Vec3): SurfaceFrame {
    const n = normalize(p);
    return frameFromNormal(this.side === 'inside' ? [-n[0], -n[1], -n[2]] : n);
  }
  closestToRay(ray: LocalRay): SurfaceHit | null {
    const t = Math.max(0, closestT(ray, [0, 0, 0]));
    return this.hitAt(this.project(at(ray, t)), t, true);
  }
}

function sphereUv(q: Vec3): [number, number] {
  return [Math.atan2(q[0], q[2]) / TAU + 0.5, Math.acos(Math.max(-1, Math.min(1, q[1]))) / Math.PI];
}

export class CylinderShape implements SurfaceShape {
  readonly kind = 'cylinder';
  constructor(readonly side: SurfaceSide = 'outside', readonly extent: CylinderExtent = 'infinite', readonly h = 1) {}
  private inRange(y: number) {
    return this.extent === 'infinite' || Math.abs(y) <= this.h + 1e-9;
  }
  intersect(ray: LocalRay): SurfaceHit | null {
    const o = ray.origin, d = ray.dir;
    const hits: SurfaceHit[] = [];
    const a = d[0] * d[0] + d[2] * d[2];
    if (a > 1e-30) {
      const b = 2 * (o[0] * d[0] + o[2] * d[2]);
      const c = o[0] * o[0] + o[2] * o[2] - 1;
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
          const p = at(ray, t);
          if (t >= 0 && this.inRange(p[1])) hits.push(this.tubeHit(p, t));
        }
      }
    }
    if (this.extent === 'capped' && Math.abs(d[1]) > 1e-12) {
      for (const cy of [-this.h, this.h]) {
        const t = (cy - o[1]) / d[1];
        const p = at(ray, t);
        if (t >= 0 && p[0] * p[0] + p[2] * p[2] <= 1 + 1e-9) {
          const out: Vec3 = [0, Math.sign(cy), 0];
          const n: Vec3 = this.side === 'inside' ? [0, -out[1], 0] : out;
          hits.push({ point: [p[0], cy, p[2]], normal: n, uv: [p[0], p[2]], t });
        }
      }
    }
    if (!hits.length) return null;
    hits.sort((x, y) => x.t - y.t);
    return this.side === 'inside' ? hits[hits.length - 1] : hits[0];
  }
  private tubeHit(p: Vec3, t: number, silhouette = false): SurfaceHit {
    const r = Math.hypot(p[0], p[2]) || 1;
    const q: Vec3 = [p[0] / r, p[1], p[2] / r];
    return { point: q, normal: this.frame(q).normal, uv: [Math.atan2(q[0], q[2]) / TAU + 0.5, q[1]], t, silhouette };
  }
  project(p: Vec3): Vec3 {
    const r = Math.hypot(p[0], p[2]);
    const y = this.extent === 'infinite' ? p[1] : Math.max(-this.h, Math.min(this.h, p[1]));
    if (r < 1e-12) return [0, y, 1];
    return [p[0] / r, y, p[2] / r];
  }
  frame(p: Vec3): SurfaceFrame {
    if (this.extent === 'capped' && Math.abs(Math.abs(p[1]) - this.h) < 1e-6 && Math.hypot(p[0], p[2]) < 1 - 1e-6) {
      const n: Vec3 = [0, Math.sign(p[1]) * (this.side === 'inside' ? -1 : 1), 0];
      return frameFromNormal(n, [0, 0, 1]);
    }
    const r = Math.hypot(p[0], p[2]) || 1;
    const out: Vec3 = [p[0] / r, 0, p[2] / r];
    const n: Vec3 = this.side === 'inside' ? [-out[0], 0, -out[2]] : out;
    // tangentU around the axis, tangentV along it
    const u = normalize(cross([0, 1, 0], n));
    return { tangentU: u, tangentV: cross(n, u), normal: n };
  }
  closestToRay(ray: LocalRay): SurfaceHit | null {
    // closest approach of the ray to the y axis, then out to the tube
    const d = ray.dir, o = ray.origin;
    const a = d[0] * d[0] + d[2] * d[2];
    const t = a > 1e-30 ? Math.max(0, -(o[0] * d[0] + o[2] * d[2]) / a) : 0;
    const p = at(ray, t);
    return this.tubeHit(this.project(p), t, true);
  }
}

export function shapeFor(params: SurfaceParams): SurfaceShape {
  const side = params.side === 'inside' ? 'inside' : 'outside';
  switch (params.shape) {
    case 'sphere':
      return new SphereShape(side);
    case 'cylinder':
      return new CylinderShape(side, params.extent ?? 'infinite', params.halfHeight ?? 1);
    case 'mesh':
      // imported model (engine/scene/mesh): BVH ray casts, closest point, interpolated normals
      return new MeshShape(params);
    default:
      return new PlaneShape();
  }
}

export interface WorldRay {
  origin: Vec3;
  dir: Vec3;
}

export interface WorldSurfaceHit extends SurfaceHit {
  world: Vec3;
  /** World-space unit normal. */
  worldNormal: Vec3;
}

/**
 * Intersect a world ray with a surface node (given its world matrix). Falls back to the closest
 * silhouette point when the ray misses (unless `silhouette` is false).
 */
export function intersectSurface(node: SurfaceParams | SceneNode, world: ArrayLike<number>, ray: WorldRay, silhouette = true): WorldSurfaceHit | null {
  const inv = m4inv(world);
  const local: LocalRay = { origin: transformPoint(inv, ray.origin), dir: transformDir(inv, ray.dir) };
  const shape = shapeFor(node as SurfaceParams);
  let hit = shape.intersect(local);
  if (!hit && silhouette) hit = shape.closestToRay(local);
  if (!hit) return null;
  return { ...hit, world: transformPoint(world, hit.point), worldNormal: transformNormal(inv, hit.normal) };
}

/**
 * Map a plane-local point to the unit sphere / cylinder ("wrap" when a surface changes type), with
 * `radius` local plane units per radian, and back. Plane origin maps to the front (+Z) point.
 */
export function wrapPoint(p: Vec3, from: string, to: string, radius: number): Vec3 {
  const flat = unwrap(p, from, radius);
  const lon = flat[0] / radius, y = flat[1] / radius;
  switch (to) {
    case 'sphere': {
      const lat = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, y));
      return [Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)];
    }
    case 'cylinder':
      return [Math.sin(lon), y, Math.cos(lon)];
    default:
      return [flat[0], flat[1], 0];
  }
}

function unwrap(p: Vec3, from: string, radius: number): Vec3 {
  switch (from) {
    case 'sphere': {
      const q = normalize(p);
      return [Math.atan2(q[0], q[2]) * radius, Math.asin(Math.max(-1, Math.min(1, q[1]))) * radius, 0];
    }
    case 'cylinder':
      return [Math.atan2(p[0], p[2]) * radius, p[1] * radius, 0];
    default:
      return [p[0], p[1], 0];
  }
}
