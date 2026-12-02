/**
 * SurfaceShape for imported meshes (`surface` node, shape 'mesh'): pen rays hit the mesh through its
 * BVH in mesh-local space at the pose the viewport shows (meshEdit.frame), with interpolated vertex
 * normals; the hit floats `meshOffset` local units above the surface (toward the viewer).
 * project = closest point, frame = interpolated normal there. When the pen slides off the model,
 * `meshEdit.silhouette` decides: stop (no hit), continue at the last hit depth, or the surface behind.
 */
import type { Vec3 } from '../../../core/types';
import { baryPoint, closestPointBvh, interpNormal, raycastBvh } from './bvh';
import { meshEdit, meshPoseAt, meshRuntime, poseBounds, type MeshNodeFields, type MeshRuntime } from './store';
import type { MeshPose } from './types';

/** Structural copies of the surfaces.ts interfaces (that module imports this one). */
interface LocalRay {
  origin: Vec3;
  dir: Vec3;
}
interface Hit {
  point: Vec3;
  normal: Vec3;
  uv: [number, number];
  t: number;
  silhouette?: boolean;
}
interface Frame {
  tangentU: Vec3;
  tangentV: Vec3;
  normal: Vec3;
}

export const DEFAULT_MESH_OFFSET = 1.5;

function frameFromNormal(n: Vec3): Frame {
  const up: Vec3 = Math.abs(n[1]) < 0.999 ? [0, 1, 0] : [1, 0, 0];
  let u: Vec3 = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
  const l = Math.hypot(u[0], u[1], u[2]) || 1;
  u = [u[0] / l, u[1] / l, u[2] / l];
  const v: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return { tangentU: u, tangentV: v, normal: n };
}

export class MeshShape {
  readonly kind = 'mesh';
  private readonly node: MeshNodeFields;
  constructor(node: unknown) {
    this.node = (node ?? {}) as MeshNodeFields;
  }

  private get offset(): number {
    const o = Number(this.node.meshOffset);
    return Number.isFinite(o) ? o : DEFAULT_MESH_OFFSET;
  }

  private geo(): { rt: MeshRuntime; pose: MeshPose; bounds: Float32Array } | null {
    const rt = meshRuntime(this.node);
    if (!rt) return null;
    const pose = meshPoseAt(rt, this.node, meshEdit.frame, meshEdit.fps);
    return { rt, pose, bounds: poseBounds(rt, pose) };
  }

  intersect(ray: LocalRay): Hit | null {
    const g = this.geo();
    if (!g) return null;
    const idx = g.rt.model.indices;
    const h = raycastBvh(g.rt.bvh, g.pose.positions, idx, ray.origin, ray.dir, Infinity, g.bounds);
    if (!h) return null;
    const p = baryPoint(g.pose.positions, idx, h.tri, h.u, h.v);
    let n = interpNormal(g.pose.normals, idx, h.tri, h.u, h.v);
    if (n[0] * ray.dir[0] + n[1] * ray.dir[1] + n[2] * ray.dir[2] > 0) n = [-n[0], -n[1], -n[2]];
    const off = this.offset;
    const point: Vec3 = [p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off];
    const dl = Math.hypot(ray.dir[0], ray.dir[1], ray.dir[2]) || 1;
    if (typeof this.node.id === 'string') meshEdit.lastDepth.set(this.node.id, h.t * dl);
    return { point, normal: n, uv: this.uvAt(g.rt, h.tri, h.u, h.v), t: h.t };
  }

  private uvAt(rt: MeshRuntime, tri: number, u: number, v: number): [number, number] {
    const uvs = rt.model.uvs;
    if (!uvs) return [u, v];
    const idx = rt.model.indices;
    const a = idx[tri * 3] * 2, b = idx[tri * 3 + 1] * 2, c = idx[tri * 3 + 2] * 2, w = 1 - u - v;
    return [uvs[a] * w + uvs[b] * u + uvs[c] * v, uvs[a + 1] * w + uvs[b + 1] * u + uvs[c + 1] * v];
  }

  /** Closest surface point (+ offset along the normal on p's side). */
  project(p: Vec3): Vec3 {
    const g = this.geo();
    if (!g) return [p[0], p[1], p[2]];
    const c = closestPointBvh(g.rt.bvh, g.pose.positions, g.rt.model.indices, p, Infinity, g.bounds);
    if (!c) return [p[0], p[1], p[2]];
    const n = this.sidedNormal(g, c.tri, c.u, c.v, p, c.point);
    const off = this.offset;
    return [c.point[0] + n[0] * off, c.point[1] + n[1] * off, c.point[2] + n[2] * off];
  }

  private sidedNormal(g: { rt: MeshRuntime; pose: MeshPose }, tri: number, u: number, v: number, p: ArrayLike<number>, c: ArrayLike<number>): Vec3 {
    const n = interpNormal(g.pose.normals, g.rt.model.indices, tri, u, v);
    const d = (p[0] - c[0]) * n[0] + (p[1] - c[1]) * n[1] + (p[2] - c[2]) * n[2];
    return d < -1e-9 ? [-n[0], -n[1], -n[2]] : n;
  }

  frame(p: Vec3): Frame {
    const g = this.geo();
    if (!g) return frameFromNormal([0, 0, 1]);
    const c = closestPointBvh(g.rt.bvh, g.pose.positions, g.rt.model.indices, p, Infinity, g.bounds);
    if (!c) return frameFromNormal([0, 0, 1]);
    return frameFromNormal(this.sidedNormal(g, c.tri, c.u, c.v, p, c.point));
  }

  closestToRay(ray: LocalRay): Hit | null {
    const mode = meshEdit.silhouette;
    if (mode === 'stop') return null;
    const id = typeof this.node.id === 'string' ? this.node.id : '';
    if (mode === 'behind') {
      const r = meshEdit.behind?.(id, ray.origin, ray.dir);
      if (!r) return null;
      return { point: [r.point[0], r.point[1], r.point[2]], normal: [r.normal[0], r.normal[1], r.normal[2]], uv: [0, 0], t: 0, silhouette: true };
    }
    const depth = meshEdit.lastDepth.get(id);
    if (depth === undefined) return null;
    const dl = Math.hypot(ray.dir[0], ray.dir[1], ray.dir[2]) || 1;
    const t = depth / dl;
    const point: Vec3 = [ray.origin[0] + ray.dir[0] * t, ray.origin[1] + ray.dir[1] * t, ray.origin[2] + ray.dir[2] * t];
    return { point, normal: this.frame(point).normal, uv: [0, 0], t, silhouette: true };
  }
}
