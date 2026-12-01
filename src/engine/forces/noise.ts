/**
 * Noise for forces (CPU mirror of the WGSL in forces.wgsl.ts).
 *  - simplex3: 3D simplex noise (Gustavson), gradients chosen by the PCG hash of the lattice corner
 *    and a seed, so the GPU computes the same values. Range about -1..1.
 *  - fbm3: octaves with gain `roughness` and lacunarity 2.
 *  - curl3: TRUE three-potential curl noise: curl(psi1, psi2, psi3) where each potential is an
 *    independent fbm field (offset sample positions), by central differences. Divergence-free, so
 *    lines do not bunch, and the flow is not confined to one family of planes (unlike a single
 *    scalar potential copied to all three components).
 */
import { pcgHash } from '../../core/random';

const F3 = 1 / 3;
const G3 = 1 / 6;
const GRAD: readonly number[][] = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

/** hash3 of three ints (mirrors WGSL hash3), xor seed. */
export function latticeHash(i: number, j: number, k: number, seed: number): number {
  const c = pcgHash(k >>> 0);
  const b = pcgHash(((j >>> 0) ^ c) >>> 0);
  return pcgHash((((i >>> 0) ^ seed) ^ b) >>> 0);
}

function corner(x: number, y: number, z: number, i: number, j: number, k: number, seed: number): number {
  const t = 0.6 - x * x - y * y - z * z;
  if (t <= 0) return 0;
  const g = GRAD[latticeHash(i, j, k, seed) % 12];
  const t2 = t * t;
  return t2 * t2 * (g[0] * x + g[1] * y + g[2] * z);
}

export function simplex3(x: number, y: number, z: number, seed = 0): number {
  const s = (x + y + z) * F3;
  const i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s);
  const t = (i + j + k) * G3;
  const x0 = x - (i - t), y0 = y - (j - t), z0 = z - (k - t);
  let i1, j1, k1, i2, j2, k2;
  if (x0 >= y0) {
    if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
    else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
  } else {
    if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
    else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
    else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
  }
  const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3;
  const x2 = x0 - i2 + 2 * G3, y2 = y0 - j2 + 2 * G3, z2 = z0 - k2 + 2 * G3;
  const x3 = x0 - 1 + 3 * G3, y3 = y0 - 1 + 3 * G3, z3 = z0 - 1 + 3 * G3;
  const n = corner(x0, y0, z0, i, j, k, seed)
    + corner(x1, y1, z1, i + i1, j + j1, k + k1, seed)
    + corner(x2, y2, z2, i + i2, j + j2, k + k2, seed)
    + corner(x3, y3, z3, i + 1, j + 1, k + 1, seed);
  return 32 * n;
}

export function fbm3(x: number, y: number, z: number, seed: number, octaves: number, roughness: number): number {
  let sum = 0, amp = 1, norm = 0, f = 1;
  const n = Math.max(1, Math.min(6, Math.round(octaves)));
  for (let o = 0; o < n; o++) {
    sum += amp * simplex3(x * f, y * f, z * f, (seed + o * 1013) >>> 0);
    norm += amp;
    amp *= roughness;
    f *= 2;
  }
  return sum / Math.max(norm, 1e-6);
}

const OFF2: [number, number, number] = [31.416, 17.123, 9.271];
const OFF3: [number, number, number] = [-12.734, 45.311, 23.917];
export const CURL_EPS = 0.01;

/** Curl of three independent potential fields at (x, y, z). Magnitude ~1. */
export function curl3(x: number, y: number, z: number, seed: number, octaves: number, roughness: number): [number, number, number] {
  const e = CURL_EPS;
  const p1 = (a: number, b: number, c: number) => fbm3(a, b, c, seed, octaves, roughness);
  const p2 = (a: number, b: number, c: number) => fbm3(a + OFF2[0], b + OFF2[1], c + OFF2[2], seed, octaves, roughness);
  const p3 = (a: number, b: number, c: number) => fbm3(a + OFF3[0], b + OFF3[1], c + OFF3[2], seed, octaves, roughness);
  const d = (f: (a: number, b: number, c: number) => number, ax: number) =>
    ax === 0 ? (f(x + e, y, z) - f(x - e, y, z)) / (2 * e)
      : ax === 1 ? (f(x, y + e, z) - f(x, y - e, z)) / (2 * e)
        : (f(x, y, z + e) - f(x, y, z - e)) / (2 * e);
  return [d(p3, 1) - d(p2, 2), d(p1, 2) - d(p3, 0), d(p2, 0) - d(p1, 1)];
}

/** Plain (rough) vector noise: three independent fbm values. */
export function vecNoise3(x: number, y: number, z: number, seed: number, octaves: number, roughness: number): [number, number, number] {
  return [
    fbm3(x, y, z, seed, octaves, roughness),
    fbm3(x + OFF2[0], y + OFF2[1], z + OFF2[2], seed, octaves, roughness),
    fbm3(x + OFF3[0], y + OFF3[1], z + OFF3[2], seed, octaves, roughness),
  ];
}
