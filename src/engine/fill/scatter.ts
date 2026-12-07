/**
 * Particle scatter for fills (pure CPU): dots on a hexagonal lattice in the fill's plane coordinates,
 * jittered per cell, kept where they fall inside the fill's triangles. The lattice is anchored to the
 * plane (the surface), so editing an outline reveals or hides dots instead of shuffling them all.
 * Deterministic: a hash of (cell, seed). Output: x y z (fill-local) + a random key in 0..1 per dot.
 */
import { hash01 } from '../../core/random';
import { SAMPLE_FLOATS, S_POS, S_TAN } from '../bake/layout';
import { fillTriangleSamples } from './bakeFill';

export interface ScatterOptions {
  /** Dots per 10 x 10 units. */
  density: number;
  /** 0 = even lattice, 1 = up to a whole cell of random offset. */
  jitter: number;
  seed: number;
  maxDots: number;
}

export interface Scatter {
  dots: Float32Array;
  count: number;
  /** Lattice spacing used (units). */
  spacing: number;
}

/** Scatter dots over fill triangles (`data` = fill samples, 3 per triangle, `count` samples). */
export function scatterFill(data: Float32Array, count: number, area: number, o: ScatterOptions): Scatter {
  const tris = Math.floor(fillTriangleSamples(data, count) / 3);
  if (!tris || !(area > 0) || !(o.density > 0)) return { dots: new Float32Array(0), count: 0, spacing: 0 };
  // hex lattice: cell area = d * h with h = d * sqrt(3) / 2; density = dots per 100 square units
  let d = Math.sqrt(100 / o.density / (Math.sqrt(3) / 2));
  const max = Math.max(1, Math.floor(o.maxDots));
  const est = area / (d * d * (Math.sqrt(3) / 2));
  if (est > max) d *= Math.sqrt(est / max);
  const h = (d * Math.sqrt(3)) / 2;
  const jit = Math.min(1, Math.max(0, o.jitter));
  const seed = o.seed >>> 0;
  const out: number[] = [];
  const seen = new Set<number>();
  const uvAt = (k: number, c: number) => data[k * SAMPLE_FLOATS + S_TAN + c];
  const pAt = (k: number, c: number) => data[k * SAMPLE_FLOATS + S_POS + c];
  for (let t = 0; t < tris && out.length / 4 < max; t++) {
    const a = t * 3, b = a + 1, c = a + 2;
    const ax = uvAt(a, 0), ay = uvAt(a, 1), bx = uvAt(b, 0), by = uvAt(b, 1), cx = uvAt(c, 0), cy = uvAt(c, 1);
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (!(Math.abs(den) > 1e-12)) continue;
    const reach = jit * d * 0.5;
    const j0 = Math.floor((Math.min(ay, by, cy) - reach) / h), j1 = Math.ceil((Math.max(ay, by, cy) + reach) / h);
    for (let j = j0; j <= j1; j++) {
      const shift = (j & 1) * d * 0.5;
      const i0 = Math.floor((Math.min(ax, bx, cx) - reach - shift) / d), i1 = Math.ceil((Math.max(ax, bx, cx) + reach - shift) / d);
      for (let i = i0; i <= i1; i++) {
        const key = (i * 73856093) ^ (j * 19349663);
        const x = i * d + shift + (hash01(i, j, seed, 1) - 0.5) * d * jit;
        const y = j * h + (hash01(i, j, seed, 2) - 0.5) * d * jit;
        const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den;
        const w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        // a dot exactly on an edge shared by two triangles counts once
        if (seen.has(key) && (w0 === 0 || w1 === 0 || w2 === 0)) continue;
        seen.add(key);
        out.push(
          w0 * pAt(a, 0) + w1 * pAt(b, 0) + w2 * pAt(c, 0),
          w0 * pAt(a, 1) + w1 * pAt(b, 1) + w2 * pAt(c, 1),
          w0 * pAt(a, 2) + w1 * pAt(b, 2) + w2 * pAt(c, 2),
          hash01(i, j, seed, 3),
        );
        if (out.length / 4 >= max) break;
      }
    }
  }
  return { dots: new Float32Array(out), count: out.length / 4, spacing: d };
}
