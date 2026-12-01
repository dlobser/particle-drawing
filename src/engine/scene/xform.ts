/**
 * Transforms <-> matrices in float64 (gl-matrix functions run on Float64Array outputs).
 *
 * Local matrix of a node: M = T * P * R * S * P^-1, where P is the optional pivot
 * (`transform.pivot`, local offset) and R comes from Euler angles in the transform's order.
 * A point x maps to t + p + R S (x - p).
 */
import { mat4, quat, vec3 } from 'gl-matrix';
import type { Transform, Vec3 } from '../../core/types';
import { eulerToMat3, mat3ToEuler, eulerNearest, type Mat3, type RotationOrder } from './euler';

export type M4 = mat4;

/** New float64 identity matrix. */
export function m4(): mat4 {
  const m = new Float64Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m as unknown as mat4;
}

export function m4clone(a: ArrayLike<number>): mat4 {
  const m = new Float64Array(16);
  for (let i = 0; i < 16; i++) m[i] = a[i];
  return m as unknown as mat4;
}

export const m4mul = (a: ArrayLike<number>, b: ArrayLike<number>): mat4 => mat4.multiply(m4(), a as mat4, b as mat4);

export function m4inv(a: ArrayLike<number>): mat4 {
  return (mat4.invert(m4(), a as mat4) as mat4 | null) ?? m4();
}

export function pivotOf(t: Transform): Vec3 {
  const p = (t as Transform & { pivot?: Vec3 }).pivot;
  return p ? [p[0], p[1], p[2]] : [0, 0, 0];
}

/** Build a 4x4 from translation, row-major rotation 3x3 and scale (column-major output). */
export function fromTRS(t: ArrayLike<number>, r: Mat3, s: ArrayLike<number>): mat4 {
  const m = m4();
  for (let c = 0; c < 3; c++) for (let row = 0; row < 3; row++) m[c * 4 + row] = r[row][c] * s[c];
  m[12] = t[0];
  m[13] = t[1];
  m[14] = t[2];
  return m;
}

export function composeTransform(t: Transform | undefined): mat4 {
  if (!t) return m4();
  const R = eulerToMat3(t.r, t.order ?? 'XYZ');
  const p = pivotOf(t);
  const m = fromTRS([0, 0, 0], R, t.s);
  // translation = t + p - R S p
  const rsp = transformDir(m, p);
  m[12] = t.t[0] + p[0] - rsp[0];
  m[13] = t.t[1] + p[1] - rsp[1];
  m[14] = t.t[2] + p[2] - rsp[2];
  return m;
}

export interface TRS {
  t: Vec3;
  /** Row-major rotation. */
  r: Mat3;
  s: Vec3;
}

/** Split a matrix into translation, rotation and (possibly negative-x) scale. Shear is dropped. */
export function decomposeTRS(m: ArrayLike<number>): TRS {
  const cx: Vec3 = [m[0], m[1], m[2]], cy: Vec3 = [m[4], m[5], m[6]], cz: Vec3 = [m[8], m[9], m[10]];
  let sx = Math.hypot(...cx);
  const sy = Math.hypot(...cy), sz = Math.hypot(...cz);
  const det = cx[0] * (cy[1] * cz[2] - cy[2] * cz[1]) - cx[1] * (cy[0] * cz[2] - cy[2] * cz[0]) + cx[2] * (cy[0] * cz[1] - cy[1] * cz[0]);
  if (det < 0) sx = -sx;
  const n = (v: Vec3, s: number): Vec3 => (Math.abs(s) > 1e-12 ? [v[0] / s, v[1] / s, v[2] / s] : [0, 0, 0]);
  let ax = n(cx, sx), ay = n(cy, sy);
  // Gram-Schmidt so the rotation is orthonormal even with a little shear
  ay = normalize(sub(ay, scale(ax, dot(ax, ay))));
  ax = normalize(ax);
  const az = cross(ax, ay);
  const r: Mat3 = [
    [ax[0], ay[0], az[0]],
    [ax[1], ay[1], az[1]],
    [ax[2], ay[2], az[2]],
  ];
  return { t: [m[12], m[13], m[14]], r, s: [sx, sy, sz] };
}

/**
 * Transform whose composed matrix equals `m` (keeps the pivot and rotation order of `like`, and
 * picks the Euler triple nearest to like.r so curves stay continuous).
 */
export function matrixToTransform(m: ArrayLike<number>, like?: Transform): Transform {
  const order: RotationOrder = like?.order ?? 'XYZ';
  const d = decomposeTRS(m);
  let r = mat3ToEuler(d.r, order);
  if (like) r = eulerNearest(r, like.r, order);
  const out: Transform = { t: d.t, r, s: d.s, order };
  if (like && (like as Transform & { pivot?: Vec3 }).pivot) {
    const p = pivotOf(like);
    const rs = fromTRS([0, 0, 0], d.r, d.s);
    const rsp = transformDir(rs, p);
    // M x = t + p - RS p + RS x  ->  t = t0 - p + RS p
    out.t = [d.t[0] - p[0] + rsp[0], d.t[1] - p[1] + rsp[1], d.t[2] - p[2] + rsp[2]];
    (out as Transform & { pivot?: Vec3 }).pivot = p;
  }
  return round(out);
}

/** Move the pivot without moving the object (adjusts translation). */
export function setPivotKeepWorld(t: Transform, pivot: Vec3): Transform {
  const m = composeTransform(t);
  const like = { ...t, pivot } as Transform;
  return matrixToTransform(m, like);
}

function round(t: Transform): Transform {
  const r = (v: number) => (Math.abs(v) < 1e-10 ? 0 : v);
  t.t = t.t.map(r) as Vec3;
  t.r = t.r.map(r) as Vec3;
  t.s = t.s.map(r) as Vec3;
  return t;
}

export function transformPoint(m: ArrayLike<number>, p: ArrayLike<number>): Vec3 {
  const x = p[0], y = p[1], z = p[2];
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
  ];
}

export function transformDir(m: ArrayLike<number>, d: ArrayLike<number>): Vec3 {
  return [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]];
}

/** Normals transform with the inverse transpose. `inv` is the inverse of the point matrix. */
export function transformNormal(inv: ArrayLike<number>, n: ArrayLike<number>): Vec3 {
  return normalize([inv[0] * n[0] + inv[1] * n[1] + inv[2] * n[2], inv[4] * n[0] + inv[5] * n[1] + inv[6] * n[2], inv[8] * n[0] + inv[9] * n[1] + inv[10] * n[2]]);
}

export function getTranslation(m: ArrayLike<number>): Vec3 {
  return [m[12], m[13], m[14]];
}

/** Unit axis (0 x, 1 y, 2 z) of a matrix's rotation, in world space. */
export function axisOf(m: ArrayLike<number>, a: number): Vec3 {
  return normalize([m[a * 4], m[a * 4 + 1], m[a * 4 + 2]]);
}

/** Blend two matrices: lerp translation and scale, slerp rotation. */
export function blendMatrices(a: ArrayLike<number>, b: ArrayLike<number>, w: number): mat4 {
  if (w <= 0) return m4clone(a);
  if (w >= 1) return m4clone(b);
  const da = decomposeTRS(a), db = decomposeTRS(b);
  const qa = mat3ToQuatRM(da.r), qb = mat3ToQuatRM(db.r);
  const q = quat.slerp(quat.create(), qa, qb, w);
  const t = vec3.lerp([0, 0, 0], da.t, db.t, w) as Vec3;
  const s = vec3.lerp([0, 0, 0], da.s, db.s, w) as Vec3;
  return fromTRS(t, quatToMat3RM(q), s);
}

function mat3ToQuatRM(r: Mat3): quat {
  const cm = new Float32Array([r[0][0], r[1][0], r[2][0], r[0][1], r[1][1], r[2][1], r[0][2], r[1][2], r[2][2]]);
  return quat.normalize(quat.create(), quat.fromMat3(quat.create(), cm));
}

function quatToMat3RM(q: ArrayLike<number>): Mat3 {
  const [x, y, z, w] = [q[0], q[1], q[2], q[3]];
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}

/**
 * Rotation that points local -Z at `dir` with local +Y as close to `up` as possible
 * (camera convention: cameras look down -Z). Row-major.
 */
export function lookRotation(dir: Vec3, up: Vec3 = [0, 1, 0]): Mat3 {
  const z = normalize([-dir[0], -dir[1], -dir[2]]);
  let x = cross(up, z);
  if (Math.hypot(...x) < 1e-9) x = cross(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z);
  x = normalize(x);
  const y = cross(z, x);
  return [
    [x[0], y[0], z[0]],
    [x[1], y[1], z[1]],
    [x[2], y[2], z[2]],
  ];
}

// small float64 vector helpers
export const sub = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: ArrayLike<number>, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: ArrayLike<number>) => Math.hypot(a[0], a[1], a[2]);
export function normalize(a: ArrayLike<number>): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-15 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}
