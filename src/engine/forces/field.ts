/**
 * Vector fields (spec "forces" > Vector field details): a 2D grid of vectors attached to a surface,
 * stored in `doc.fields` as an asset:
 *
 *   { id, name, kind: 'vectorField', w: 256, h: 256, surface: nodeId, size: [W, H] (units, centred on
 *     the surface origin), data: base64 Float32 xyz per cell (row 0 = bottom), provider?: string }
 *
 * Vectors are in the surface's local space; length 1 = full strength. The decoded grid is cached
 * per field and edited in place while painting (the paint tool commits the new data on pen-up).
 *
 * Per-frame fields: a field with `provider: '<id>'` asks the registered FieldProvider for its grid at
 * each time (e.g. a fluid simulation's cached frames). Providers return null to fall back to `data`.
 */
import { mat4 } from 'gl-matrix';
import type { Id, PDDocument } from '../../core/types';
import type { V3 } from './math';

export interface VectorField {
  id: Id;
  name: string;
  kind: 'vectorField';
  w: number;
  h: number;
  surface: Id;
  size: [number, number];
  data: string;
  provider?: string;
  [extra: string]: unknown;
}

export interface FieldGrid {
  w: number;
  h: number;
  /** xyz per cell, row-major, row 0 = bottom (y = -H/2). */
  data: Float32Array;
}

export interface FieldProvider {
  id: string;
  /** The grid for `field` at time t (frames), or null to use the stored data. Must be a pure function of (field, t). */
  frame(field: VectorField, t: number, doc: PDDocument): FieldGrid | null;
}

const providers = new Map<string, FieldProvider>();
export function registerFieldProvider(p: FieldProvider): void {
  providers.set(p.id, p);
}

export const isVectorField = (f: unknown): f is VectorField => !!f && typeof f === 'object' && (f as VectorField).kind === 'vectorField';
export const listFields = (doc: PDDocument): VectorField[] => (doc.fields ?? []).filter(isVectorField);

// ---- encoding
export function encodeFloats(a: Float32Array): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function decodeFloats(s: string): Float32Array {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer, 0, Math.floor(bytes.length / 4));
}

export function createVectorField(id: Id, name: string, surface: Id, size: [number, number], w = 256, h = 256): VectorField {
  return { id, name, kind: 'vectorField', w, h, surface, size, data: encodeFloats(new Float32Array(w * h * 3)) };
}

const decoded = new WeakMap<VectorField, { data: string; grid: FieldGrid }>();
/** Decoded grid (cached; the paint tool edits it in place). */
export function fieldGrid(f: VectorField): FieldGrid {
  const hit = decoded.get(f);
  if (hit && hit.data === f.data) return hit.grid;
  let data = f.data ? decodeFloats(f.data) : new Float32Array(0);
  if (data.length !== f.w * f.h * 3) {
    const full = new Float32Array(f.w * f.h * 3);
    full.set(data.subarray(0, Math.min(data.length, full.length)));
    data = full;
  }
  const grid = { w: f.w, h: f.h, data };
  decoded.set(f, { data: f.data, grid });
  return grid;
}

/** Grid for a field at time t: provider frame or the stored data. */
export function fieldGridAt(doc: PDDocument, f: VectorField, t: number): FieldGrid {
  const p = f.provider ? providers.get(f.provider) : undefined;
  return (p && p.frame(f, t, doc)) || fieldGrid(f);
}

/** Bilinear sample at grid coords (x, y in cells, 0..w-1 / 0..h-1). Outside = zero. */
export function sampleGrid(g: FieldGrid, x: number, y: number): V3 {
  if (!(x >= 0 && y >= 0 && x <= g.w - 1 && y <= g.h - 1)) return [0, 0, 0];
  const i = Math.min(Math.floor(x), g.w - 2), j = Math.min(Math.floor(y), g.h - 2);
  const fx = x - i, fy = y - j;
  const d = g.data;
  const out: V3 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const a = d[(j * g.w + i) * 3 + c], b = d[(j * g.w + i + 1) * 3 + c];
    const e = d[((j + 1) * g.w + i) * 3 + c], f = d[((j + 1) * g.w + i + 1) * 3 + c];
    out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (e * (1 - fx) + f * fx) * fy;
  }
  return out;
}

/** Surface-local (x, y) -> grid coords. */
export function localToGrid(f: { w: number; h: number; size: [number, number] }, x: number, y: number): [number, number] {
  return [(x / f.size[0] + 0.5) * (f.w - 1), (y / f.size[1] + 0.5) * (f.h - 1)];
}
export function gridToLocal(f: { w: number; h: number; size: [number, number] }, gx: number, gy: number): [number, number] {
  return [(gx / (f.w - 1) - 0.5) * f.size[0], (gy / (f.h - 1) - 0.5) * f.size[1]];
}

export interface FieldMotion {
  /** Blend to a second field (0 = A only). */
  blend: number;
  scroll: [number, number];
  /** degrees per second */
  rotate: number;
}

/**
 * World-space sampler for a field force: world point -> world vector, with blend between two fields,
 * scroll and rotation over time.
 */
export function makeFieldSampler(
  doc: PDDocument, a: VectorField, b: VectorField | undefined, surfaceWorld: mat4, motion: FieldMotion, fps: number,
): (p: V3, t: number) => V3 {
  const inv = mat4.invert(mat4.create(), surfaceWorld) ?? mat4.create();
  const M = surfaceWorld;
  return (p, t) => {
    const ts = t / Math.max(fps, 1e-6);
    let x = inv[0] * p[0] + inv[4] * p[1] + inv[8] * p[2] + inv[12];
    let y = inv[1] * p[0] + inv[5] * p[1] + inv[9] * p[2] + inv[13];
    x -= motion.scroll[0] * ts;
    y -= motion.scroll[1] * ts;
    const ang = (motion.rotate * ts * Math.PI) / 180;
    const c = Math.cos(ang), s = Math.sin(ang);
    const rx = x * c + y * s, ry = -x * s + y * c; // sample the field rotated by +ang
    const at = (f: VectorField) => {
      const [gx, gy] = localToGrid(f, rx, ry);
      return sampleGrid(fieldGridAt(doc, f, t), gx, gy);
    };
    let v = at(a);
    if (b && motion.blend > 0) {
      const w = Math.min(1, Math.max(0, motion.blend));
      const vb = at(b);
      v = [v[0] + (vb[0] - v[0]) * w, v[1] + (vb[1] - v[1]) * w, v[2] + (vb[2] - v[2]) * w];
    }
    const vx = v[0] * c - v[1] * s, vy = v[0] * s + v[1] * c;
    return [M[0] * vx + M[4] * vy + M[8] * v[2], M[1] * vx + M[5] * vy + M[9] * v[2], M[2] * vx + M[6] * vy + M[10] * v[2]];
  };
}

// ---- field paint brushes (pure, edit the grid in place)
export type FieldBrushType = 'comb' | 'swirl' | 'pinch' | 'bulge' | 'smooth' | 'erase' | 'set';

export interface FieldDab {
  type: FieldBrushType;
  /** centre in grid cells */
  cx: number;
  cy: number;
  /** radius in cells */
  radius: number;
  /** 0..1 per dab (x pressure) */
  strength: number;
  /** comb direction (grid space, any length) */
  dir?: [number, number];
  /** set-to value */
  value?: V3;
}

export function paintField(g: FieldGrid, dab: FieldDab): void {
  const r = Math.max(dab.radius, 0.5);
  const x0 = Math.max(0, Math.floor(dab.cx - r)), x1 = Math.min(g.w - 1, Math.ceil(dab.cx + r));
  const y0 = Math.max(0, Math.floor(dab.cy - r)), y1 = Math.min(g.h - 1, Math.ceil(dab.cy + r));
  const d = g.data;
  const src = dab.type === 'smooth' ? d.slice() : d;
  let dx = dab.dir?.[0] ?? 0, dy = dab.dir?.[1] ?? 0;
  const dl = Math.hypot(dx, dy);
  if (dl > 0) {
    dx /= dl;
    dy /= dl;
  }
  for (let j = y0; j <= y1; j++) {
    for (let i = x0; i <= x1; i++) {
      const ox = i - dab.cx, oy = j - dab.cy;
      const q = Math.hypot(ox, oy) / r;
      if (q >= 1) continue;
      const k = Math.min(1, dab.strength * (1 - q * q) * (1 - q * q));
      const o = (j * g.w + i) * 3;
      const ol = Math.hypot(ox, oy) || 1;
      switch (dab.type) {
        case 'comb': d[o] += (dx - d[o]) * k; d[o + 1] += (dy - d[o + 1]) * k; break;
        case 'swirl': d[o] += (-oy / ol - d[o]) * k; d[o + 1] += (ox / ol - d[o + 1]) * k; break;
        case 'pinch': d[o] += (-ox / ol - d[o]) * k; d[o + 1] += (-oy / ol - d[o + 1]) * k; break;
        case 'bulge': d[o] += (ox / ol - d[o]) * k; d[o + 1] += (oy / ol - d[o + 1]) * k; break;
        case 'erase': d[o] *= 1 - k; d[o + 1] *= 1 - k; d[o + 2] *= 1 - k; break;
        case 'set': {
          const v = dab.value ?? [0, 0, 0];
          for (let c = 0; c < 3; c++) d[o + c] += (v[c] - d[o + c]) * k;
          break;
        }
        case 'smooth': {
          for (let c = 0; c < 3; c++) {
            let s = 0, n = 0;
            for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              const ii = i + a, jj = j + b;
              if (ii < 0 || jj < 0 || ii >= g.w || jj >= g.h) continue;
              s += src[(jj * g.w + ii) * 3 + c];
              n++;
            }
            if (n) d[o + c] += (s / n - d[o + c]) * k;
          }
          break;
        }
      }
    }
  }
}

/** Generate from strokes: each polyline (grid coords, xy pairs) combs the field along its direction. */
export function combFromPolylines(g: FieldGrid, polylines: number[][], radius: number, strength = 1): void {
  for (const pl of polylines) {
    for (let k = 0; k + 3 < pl.length; k += 2) {
      const ax = pl[k], ay = pl[k + 1], bx = pl[k + 2], by = pl[k + 3];
      const seg = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.ceil(seg / Math.max(radius * 0.5, 0.5)));
      for (let s = 0; s < n; s++) {
        const t = (s + 0.5) / n;
        paintField(g, { type: 'comb', cx: ax + (bx - ax) * t, cy: ay + (by - ay) * t, radius, strength, dir: [bx - ax, by - ay] });
      }
    }
  }
}

// ---- import from image (R = X, G = Y, B = Z, 0.5 = zero)
export interface FieldImportOptions {
  /** Output length for a full-scale channel. */
  range: number;
  flip: [boolean, boolean, boolean];
  /** Treat channels as 0..1 instead of signed around 0.5. */
  unsigned: boolean;
  /** Multiply by alpha. */
  alphaStrength: boolean;
}
export const DEFAULT_IMPORT: FieldImportOptions = { range: 1, flip: [false, false, false], unsigned: false, alphaStrength: false };

/** Decode one RGBA pixel (0..255) to a vector. */
export function decodePixel(r: number, g: number, b: number, a: number, o: FieldImportOptions): V3 {
  const ch = (c: number) => (o.unsigned ? c / 255 : (c / 255 - 0.5) * 2) * o.range;
  const k = o.alphaStrength ? a / 255 : 1;
  return [ch(r) * k * (o.flip[0] ? -1 : 1), ch(g) * k * (o.flip[1] ? -1 : 1), ch(b) * k * (o.flip[2] ? -1 : 1)];
}

/** Image (row 0 = top) -> field grid w x h (row 0 = bottom), nearest-neighbour resample. */
export function decodeFieldImage(rgba: ArrayLike<number>, iw: number, ih: number, w: number, h: number, o: FieldImportOptions = DEFAULT_IMPORT): Float32Array {
  const out = new Float32Array(w * h * 3);
  for (let j = 0; j < h; j++) {
    const iy = Math.min(ih - 1, Math.floor(((h - 1 - j) + 0.5) * ih / h));
    for (let i = 0; i < w; i++) {
      const ix = Math.min(iw - 1, Math.floor((i + 0.5) * iw / w));
      const p = (iy * iw + ix) * 4;
      const v = decodePixel(rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3], o);
      out.set(v, (j * w + i) * 3);
    }
  }
  return out;
}

/** Field grid -> RGBA image (row 0 = top), signed encoding with `range` = full scale. */
export function encodeFieldImage(g: FieldGrid, range = 1): Uint8ClampedArray {
  const out = new Uint8ClampedArray(g.w * g.h * 4);
  for (let j = 0; j < g.h; j++) {
    for (let i = 0; i < g.w; i++) {
      const o = (j * g.w + i) * 3, p = ((g.h - 1 - j) * g.w + i) * 4;
      for (let c = 0; c < 3; c++) out[p + c] = Math.round((g.data[o + c] / range / 2 + 0.5) * 255);
      out[p + 3] = 255;
    }
  }
  return out;
}
