/**
 * Rotation-minimising frames along a sampled curve (double reflection, Wang et al. 2008),
 * seeded from the surface normal so the side vector never flips.
 */
import type { Vec3 } from '../../curves/vec3';

/** Fills normals and sides (xyz per sample). side = tangent x normal (right of travel). */
export function computeFrames(
  positions: ArrayLike<number>,
  tangents: ArrayLike<number>,
  count: number,
  seedNormal: Vec3,
  outNormals: Float32Array,
  outSides: Float32Array,
): void {
  if (count === 0) return;
  const t0: Vec3 = [tangents[0], tangents[1], tangents[2]];
  let n = orthonormalise(seedNormal, t0);
  write(outNormals, outSides, 0, t0, n);
  for (let i = 0; i < count - 1; i++) {
    const xi: Vec3 = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const xj: Vec3 = [positions[i * 3 + 3], positions[i * 3 + 4], positions[i * 3 + 5]];
    const ti: Vec3 = [tangents[i * 3], tangents[i * 3 + 1], tangents[i * 3 + 2]];
    const tj: Vec3 = [tangents[i * 3 + 3], tangents[i * 3 + 4], tangents[i * 3 + 5]];
    const v1 = sub(xj, xi);
    const c1 = dot(v1, v1);
    if (c1 < 1e-18) {
      write(outNormals, outSides, i + 1, tj, orthonormalise(n, tj));
      continue;
    }
    const nL = sub(n, scale(v1, (2 / c1) * dot(v1, n)));
    const tL = sub(ti, scale(v1, (2 / c1) * dot(v1, ti)));
    const v2 = sub(tj, tL);
    const c2 = dot(v2, v2);
    n = c2 < 1e-18 ? nL : sub(nL, scale(v2, (2 / c2) * dot(v2, nL)));
    n = orthonormalise(n, tj);
    write(outNormals, outSides, i + 1, tj, n);
  }
}

function write(N: Float32Array, S: Float32Array, i: number, t: Vec3, n: Vec3) {
  N[i * 3] = n[0];
  N[i * 3 + 1] = n[1];
  N[i * 3 + 2] = n[2];
  const s = cross(t, n);
  S[i * 3] = s[0];
  S[i * 3 + 1] = s[1];
  S[i * 3 + 2] = s[2];
}

function orthonormalise(n: Vec3, t: Vec3): Vec3 {
  let r = sub(n, scale(t, dot(n, t)));
  let l = Math.hypot(r[0], r[1], r[2]);
  if (l < 1e-6) {
    // normal parallel to tangent: pick any perpendicular
    const a: Vec3 = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    r = sub(a, scale(t, dot(a, t)));
    l = Math.hypot(r[0], r[1], r[2]);
  }
  return [r[0] / l, r[1] / l, r[2] / l];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
