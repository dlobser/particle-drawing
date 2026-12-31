/**
 * Vector fields at the particle stage (target "particles" / "both"): the grids a field force samples are
 * packed into the parameter buffer (group 0 binding 5) so the dot shader can read them.
 *
 *   force record float 78 (R_FIELD) = field block slot (0 = no field: the force does nothing to dots)
 *   field block (1 slot): v0 [grid A base slot, grid B base slot (0 = none), 0, 0]
 *                         v1 [A cells w, A cells h, A size W, A size H], v2 the same for B
 *                         v3, v4 rows of the surface's inverse world matrix giving local x and y
 *                         v5, v6, v7 the surface's world axes (columns 0-2, xyz)
 *   grid block: w x h x 3 floats from the base slot (xyz per cell, row 0 = bottom)
 *
 * A grid larger than FIELD_DOT_RES cells on a side is resampled down for the dots (the strokes stage
 * always reads the full grid). `fieldBlockPoint` is the CPU mirror of WGSL `pdFieldAt` (forces.wgsl.ts)
 * and is what the tests compare with `makeFieldSampler` (field.ts).
 */
import type { mat4 } from 'gl-matrix';
import { sampleGrid, type FieldGrid, type VectorField } from './field';
import type { V3 } from './math';

/** Most cells per side a field keeps at the particle stage. */
export const FIELD_DOT_RES = 128;
/** Floats per parameter slot (reveal/params.ts STROKE_PARAM_FLOATS; repeated here to keep this file free of that import). */
const SLOT = 128;

/** What a field force samples (set by prepare.ts on the force's extras). */
export interface FieldSource {
  a: VectorField;
  b?: VectorField;
  surfaceWorld: mat4;
}

/** The grid the dots read: the grid itself up to `max` cells per side, else an area-averaged resample. */
export function dotGrid(g: FieldGrid, max = FIELD_DOT_RES): FieldGrid {
  if (g.w < 1 || g.h < 1) return { w: 2, h: 2, data: new Float32Array(12) };
  // a 1-cell-wide grid has nothing to interpolate: repeat it so every grid the dots read is at least 2 x 2
  if (g.w < 2 || g.h < 2) g = widen(g);
  if (g.w <= max && g.h <= max) return g;
  const w = Math.min(g.w, max), h = Math.min(g.h, max);
  const data = new Float32Array(w * h * 3);
  // nodes stay corner aligned, so local -> grid coordinates use the same formula at either resolution
  const kx = (g.w - 1) / (w - 1), ky = (g.h - 1) / (h - 1);
  const cl = (v: number, hi: number) => Math.min(Math.max(v, 0), hi);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const o = (j * w + i) * 3;
      for (const dy of [-0.25, 0.25]) {
        for (const dx of [-0.25, 0.25]) {
          const v = sampleGrid(g, cl((i + dx) * kx, g.w - 1), cl((j + dy) * ky, g.h - 1));
          data[o] += v[0] / 4;
          data[o + 1] += v[1] / 4;
          data[o + 2] += v[2] / 4;
        }
      }
    }
  }
  return { w, h, data };
}

function widen(g: FieldGrid): FieldGrid {
  const w = Math.max(2, g.w), h = Math.max(2, g.h);
  const data = new Float32Array(w * h * 3);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const s = (Math.min(j, g.h - 1) * g.w + Math.min(i, g.w - 1)) * 3;
      data.set(g.data.subarray(s, s + 3), (j * w + i) * 3);
    }
  }
  return { w, h, data };
}

export interface PackedGrid {
  base: number;
  w: number;
  h: number;
  size: [number, number];
}

/** Write a field block (see header) at `slot`. */
export function packFieldBlock(data: Float32Array, slot: number, a: PackedGrid, b: PackedGrid | null, surfaceWorld: ArrayLike<number>, inverse: ArrayLike<number>): void {
  const o = slot * SLOT;
  data[o] = a.base;
  data[o + 1] = b ? b.base : 0;
  data.set([a.w, a.h, a.size[0], a.size[1]], o + 4);
  if (b) data.set([b.w, b.h, b.size[0], b.size[1]], o + 8);
  const inv = inverse, M = surfaceWorld;
  data.set([inv[0], inv[4], inv[8], inv[12]], o + 12);
  data.set([inv[1], inv[5], inv[9], inv[13]], o + 16);
  data.set([M[0], M[1], M[2], 0], o + 20);
  data.set([M[4], M[5], M[6], 0], o + 24);
  data.set([M[8], M[9], M[10], 0], o + 28);
}

function blockGrid(data: Float32Array, base: number, o: number, lx: number, ly: number): V3 {
  const w = data[o], h = data[o + 1];
  if (base === 0 || w < 2 || h < 2) return [0, 0, 0];
  const gx = (lx / data[o + 2] + 0.5) * (w - 1), gy = (ly / data[o + 3] + 0.5) * (h - 1);
  if (!(gx >= 0 && gy >= 0 && gx <= w - 1 && gy <= h - 1)) return [0, 0, 0];
  const i = Math.min(Math.floor(gx), w - 2), j = Math.min(Math.floor(gy), h - 2);
  const fx = gx - i, fy = gy - j;
  const at = (cell: number, c: number) => data[base * SLOT + cell * 3 + c];
  const out: V3 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p = at(j * w + i, c), q = at(j * w + i + 1, c), r = at((j + 1) * w + i, c), s = at((j + 1) * w + i + 1, c);
    out[c] = (p * (1 - fx) + q * fx) * (1 - fy) + (r * (1 - fx) + s * fx) * fy;
  }
  return out;
}

/** World vector of a packed field at world point p (CPU mirror of WGSL pdFieldAt). `ts` = seconds, `rotate` = degrees per second. */
export function fieldBlockPoint(data: Float32Array, slot: number, p: V3, ts: number, blend: number, scroll: [number, number], rotate: number): V3 {
  const o = slot * SLOT;
  const lx = data[o + 12] * p[0] + data[o + 13] * p[1] + data[o + 14] * p[2] + data[o + 15] - scroll[0] * ts;
  const ly = data[o + 16] * p[0] + data[o + 17] * p[1] + data[o + 18] * p[2] + data[o + 19] - scroll[1] * ts;
  const ang = (rotate * ts * Math.PI) / 180;
  const c = Math.cos(ang), s = Math.sin(ang);
  const rx = lx * c + ly * s, ry = -lx * s + ly * c;
  let v = blockGrid(data, data[o], o + 4, rx, ry);
  if (data[o + 1] > 0.5 && blend > 0) {
    const k = Math.min(1, Math.max(0, blend));
    const vb = blockGrid(data, data[o + 1], o + 8, rx, ry);
    v = [v[0] + (vb[0] - v[0]) * k, v[1] + (vb[1] - v[1]) * k, v[2] + (vb[2] - v[2]) * k];
  }
  const vx = v[0] * c - v[1] * s, vy = v[0] * s + v[1] * c;
  return [
    data[o + 20] * vx + data[o + 24] * vy + data[o + 28] * v[2],
    data[o + 21] * vx + data[o + 25] * vy + data[o + 29] * v[2],
    data[o + 22] * vx + data[o + 26] * vy + data[o + 30] * v[2],
  ];
}
