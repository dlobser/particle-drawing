/**
 * Deforming meshes: each point is bound to its closest triangle on the rest pose with barycentric
 * weights (u, v) and an offset in the triangle's frame (along its first edge, the interpolated normal
 * and their cross product: mostly "height above the surface"). Evaluating the binding against a
 * deformed pose moves the point with its triangle; for rigid motion of a triangle it is exact.
 */
import { baryPoint, closestPointBvh, interpNormal, type Bvh } from './bvh';

export interface MeshGeometry {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  indices: ArrayLike<number>;
}

export interface PointBinding {
  tri: Uint32Array;
  u: Float32Array;
  v: Float32Array;
  /** Offset in the triangle frame: [along edge, along normal, along normal x edge] per point. */
  off: Float32Array;
}

type V3 = [number, number, number];

/** Orthonormal frame of a triangle at barycentric (u, v): edge direction, normal, bitangent. */
export function triangleFrame(g: MeshGeometry, tri: number, u: number, v: number): { t: V3; n: V3; b: V3 } {
  const idx = g.indices, p = g.positions;
  const a = idx[tri * 3] * 3, b = idx[tri * 3 + 1] * 3;
  let tx = p[b] - p[a], ty = p[b + 1] - p[a + 1], tz = p[b + 2] - p[a + 2];
  const n = interpNormal(g.normals, idx, tri, u, v);
  const k = tx * n[0] + ty * n[1] + tz * n[2];
  tx -= n[0] * k;
  ty -= n[1] * k;
  tz -= n[2] * k;
  let l = Math.hypot(tx, ty, tz);
  if (l < 1e-12) {
    // degenerate edge: any tangent perpendicular to n
    const h: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const kk = h[0] * n[0] + h[1] * n[1] + h[2] * n[2];
    tx = h[0] - n[0] * kk;
    ty = h[1] - n[1] * kk;
    tz = h[2] - n[2] * kk;
    l = Math.hypot(tx, ty, tz) || 1;
  }
  const t: V3 = [tx / l, ty / l, tz / l];
  const bb: V3 = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  return { t, n, b: bb };
}

/** Bind points (xyz, `stride` floats apart) to the rest geometry through its BVH. */
export function bindPoints(rest: MeshGeometry, bvh: Bvh, points: ArrayLike<number>, count: number, stride = 3, offset = 0): PointBinding {
  const out: PointBinding = { tri: new Uint32Array(count), u: new Float32Array(count), v: new Float32Array(count), off: new Float32Array(count * 3) };
  for (let i = 0; i < count; i++) {
    const o = i * stride + offset;
    const p: V3 = [points[o], points[o + 1], points[o + 2]];
    const hit = closestPointBvh(bvh, rest.positions, rest.indices, p);
    if (!hit) continue;
    bindOne(rest, out, i, p, hit.tri, hit.u, hit.v);
  }
  return out;
}

/** Fill binding entry i for point p on triangle tri at (u, v). */
export function bindOne(g: MeshGeometry, out: PointBinding, i: number, p: V3, tri: number, u: number, v: number): void {
  const s = baryPoint(g.positions, g.indices, tri, u, v);
  const f = triangleFrame(g, tri, u, v);
  const d: V3 = [p[0] - s[0], p[1] - s[1], p[2] - s[2]];
  out.tri[i] = tri;
  out.u[i] = u;
  out.v[i] = v;
  out.off[i * 3] = d[0] * f.t[0] + d[1] * f.t[1] + d[2] * f.t[2];
  out.off[i * 3 + 1] = d[0] * f.n[0] + d[1] * f.n[1] + d[2] * f.n[2];
  out.off[i * 3 + 2] = d[0] * f.b[0] + d[1] * f.b[1] + d[2] * f.b[2];
}

/** Position of bound point i on a (deformed) geometry; `normalOut` receives the interpolated normal. */
export function boundPoint(g: MeshGeometry, bind: PointBinding, i: number, normalOut?: number[]): V3 {
  const tri = bind.tri[i], u = bind.u[i], v = bind.v[i];
  const s = baryPoint(g.positions, g.indices, tri, u, v);
  const f = triangleFrame(g, tri, u, v);
  const a = bind.off[i * 3], h = bind.off[i * 3 + 1], c = bind.off[i * 3 + 2];
  if (normalOut) {
    normalOut[0] = f.n[0];
    normalOut[1] = f.n[1];
    normalOut[2] = f.n[2];
  }
  return [s[0] + f.t[0] * a + f.n[0] * h + f.b[0] * c, s[1] + f.t[1] * a + f.n[1] * h + f.b[1] * c, s[2] + f.t[2] * a + f.n[2] * h + f.b[2] * c];
}
