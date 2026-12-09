/**
 * Deterministic randomness for stroke sound (self-contained: the DSP folder imports nothing outside
 * itself, so it can be bundled into an AudioWorkletProcessor). `hash32` mixes integers (stroke seed,
 * frame, grain index...) into one 32-bit value; `Rng` is a small seeded stream (mulberry32).
 * Same inputs = same numbers, in the editor, the worklet and the offline render alike.
 */

/** PCG-style integer hash (same constants as core/random.ts pcgHash). */
export function pcg32(v: number): number {
  const state = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0;
  const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

/** Hash several integers into one 32-bit value. */
export function hash32(...vals: number[]): number {
  let h = 0x9e3779b9;
  for (const v of vals) h = pcg32((h ^ (v >>> 0)) >>> 0);
  return h;
}

/** Uniform float in [0, 1) from integers. */
export const hashUnit = (...vals: number[]): number => hash32(...vals) / 4294967296;

/** FNV-1a hash of a string (stroke ids). */
export function hashText(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Seeded uniform stream (mulberry32). */
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  /** Next uint32. */
  uint(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  /** Uniform in [0, 1). */
  next(): number {
    return this.uint() / 4294967296;
  }
  /** Uniform in [-1, 1). */
  signed(): number {
    return this.next() * 2 - 1;
  }
}
