/**
 * Deterministic hashing. All randomness in evaluation is a hash of ids/seeds + frame.
 * pcgHash mirrors the WGSL `pcg` function in src/engine/shaders/common.wgsl.ts: keep them identical.
 */
export function pcgHash(v: number): number {
  let state = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0;
  const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

/** Hash several integers into one 32-bit value. */
export function hashInts(...vals: number[]): number {
  let h = 0x9e3779b9;
  for (const v of vals) h = pcgHash((h ^ (v >>> 0)) >>> 0);
  return h;
}

/** Uniform float in [0,1) from integer inputs. */
export function hash01(...vals: number[]): number {
  return hashInts(...vals) / 4294967296;
}

/** Hash a string id to a 32-bit integer (FNV-1a). */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Smooth 1D value noise in [0,1], deterministic per seed. */
export function valueNoise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash01(seed, i), b = hash01(seed, i + 1);
  const t = f * f * (3 - 2 * f);
  return a + (b - a) * t;
}
