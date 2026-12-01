/**
 * Euler angles <-> rotation matrices / quaternions (pure, float64).
 *
 * Convention (Maya): rotation order "XYZ" means rotate about X first, then Y, then Z, about the
 * fixed parent axes, so the matrix is Rz * Ry * Rx (column vectors). Angles are in degrees.
 * Rotation is stored as Euler angles with a selectable order (clean animation curves) and
 * converted to quaternions/matrices internally.
 */
import { quat } from 'gl-matrix';
import type { Transform, Vec3 } from '../../core/types';

export type RotationOrder = Transform['order'];
export const ROTATION_ORDERS: RotationOrder[] = ['XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'];

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

/** 3x3 row-major rotation matrix (m[row][col]). */
export type Mat3 = [[number, number, number], [number, number, number], [number, number, number]];

function axisRot(axis: number, deg: number): Mat3 {
  const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R);
  if (axis === 0) return [[1, 0, 0], [0, c, -s], [0, s, c]];
  if (axis === 1) return [[c, 0, s], [0, 1, 0], [-s, 0, c]];
  return [[c, -s, 0], [s, c, 0], [0, 0, 1]];
}

export function mul3(a: Mat3, b: Mat3): Mat3 {
  const o: Mat3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
  return o;
}

const axisIndex = (c: string) => 'XYZ'.indexOf(c);

/** Rotation matrix (row-major 3x3) for Euler degrees r = [rx, ry, rz] and an order. */
export function eulerToMat3(r: Vec3, order: RotationOrder = 'XYZ'): Mat3 {
  let m: Mat3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const ch of order) {
    const a = axisIndex(ch);
    m = mul3(axisRot(a, r[a]), m); // later rotations multiply on the left
  }
  return m;
}

/** Euler degrees for a rotation matrix (row-major 3x3, orthonormal) in a given order. */
export function mat3ToEuler(m: Mat3, order: RotationOrder = 'XYZ'): Vec3 {
  const i = axisIndex(order[0]), j = axisIndex(order[1]), k = axisIndex(order[2]);
  // even permutation of (0,1,2) -> +1
  const sign = (j - i + 3) % 3 === 1 ? 1 : -1;
  const out: Vec3 = [0, 0, 0];
  const sb = Math.max(-1, Math.min(1, -sign * m[k][i]));
  const b = Math.asin(sb);
  let a: number, c: number;
  if (Math.abs(sb) < 1 - 1e-9) {
    a = Math.atan2(sign * m[k][j], m[k][k]);
    c = Math.atan2(sign * m[j][i], m[i][i]);
  } else {
    // gimbal lock: put everything in the first angle
    c = 0;
    a = Math.atan2(-sign * m[j][k], m[j][j]);
  }
  out[i] = a * R2D;
  out[j] = b * R2D;
  out[k] = c * R2D;
  return out;
}

export function eulerToQuat(r: Vec3, order: RotationOrder = 'XYZ'): quat {
  return mat3ToQuat(eulerToMat3(r, order));
}

export function mat3ToQuat(m: Mat3): quat {
  // gl-matrix fromMat3 takes column-major
  const cm = new Float32Array([m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);
  const q = quat.fromMat3(quat.create(), cm);
  return quat.normalize(q, q);
}

export function quatToMat3(q: ArrayLike<number>): Mat3 {
  const [x, y, z, w] = [q[0], q[1], q[2], q[3]];
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}

export function quatToEuler(q: ArrayLike<number>, order: RotationOrder = 'XYZ', near?: Vec3): Vec3 {
  const e = mat3ToEuler(quatToMat3(q), order);
  return near ? eulerNearest(e, near, order) : e;
}

const wrapNear = (a: number, ref: number) => a + 360 * Math.round((ref - a) / 360);

/**
 * Of the equivalent Euler triples for the same rotation, return the one closest to `ref`
 * (keeps animation curves continuous: no 180 degree flips, no 360 degree jumps).
 */
export function eulerNearest(e: Vec3, ref: Vec3, order: RotationOrder = 'XYZ'): Vec3 {
  const i = axisIndex(order[0]), j = axisIndex(order[1]), k = axisIndex(order[2]);
  const a: Vec3 = [wrapNear(e[0], ref[0]), wrapNear(e[1], ref[1]), wrapNear(e[2], ref[2])];
  // alternative solution: (a + 180, 180 - b, c + 180)
  const alt: Vec3 = [0, 0, 0];
  alt[i] = wrapNear(e[i] + 180, ref[i]);
  alt[j] = wrapNear(180 - e[j], ref[j]);
  alt[k] = wrapNear(e[k] + 180, ref[k]);
  const dist = (v: Vec3) => Math.abs(v[0] - ref[0]) + Math.abs(v[1] - ref[1]) + Math.abs(v[2] - ref[2]);
  return dist(alt) < dist(a) - 1e-9 ? alt : a;
}
