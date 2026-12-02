/**
 * Fluid velocity as vector fields (forces/field.ts per-frame field providers):
 *  - provider "fluid": a live view of a fluid node's cached velocity (`field.fluid = nodeId`), used for
 *    the field preview and by field forces that want the flow itself;
 *  - provider "fluidSeq": an exported sequence (`field.frames: base64 Float32 xyz per frame`,
 *    `frameStart`, `frameStep`), reusable without the sim. Linear between stored frames.
 * Vectors are velocity in units/s divided by FIELD_SCALE (so 100 u/s = length 1 = full strength).
 * Fields are centred on the surface origin; the domain may be offset, so samples go through the domain.
 */
import type { PDDocument, SceneNode } from '../../core/types';
import { decodeFloats, registerFieldProvider, type FieldGrid, type VectorField } from '../forces/field';
import { C_VEL, samplePairAt, toGrid, type SimData } from './cache';
import { simFor } from './scene';

export const FIELD_SCALE = 100;

/** Field size (centred on the surface origin) covering a domain. */
export function fieldSizeFor(center: [number, number], size: [number, number]): [number, number] {
  return [2 * (Math.abs(center[0]) + size[0] / 2), 2 * (Math.abs(center[1]) + size[1] / 2)];
}

/** Velocity grid of a sim at t on a field layout (node-based cells, row 0 = bottom). */
export function velocityGrid(sim: SimData, f: { w: number; h: number; size: [number, number] }, t: number): Float32Array {
  const out = new Float32Array(f.w * f.h * 3);
  const c = sim.meta.domain.center, S = sim.meta.domain.size;
  const tmp: [number, number] = [0, 0];
  for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) {
    const x = (i / Math.max(1, f.w - 1) - 0.5) * f.size[0] - c[0];
    const y = (j / Math.max(1, f.h - 1) - 0.5) * f.size[1] - c[1];
    if (Math.abs(x) > S[0] / 2 || Math.abs(y) > S[1] / 2) continue;
    const [gx, gy] = toGrid(sim.meta, x, y);
    samplePairAt(sim, t, C_VEL, gx, gy, tmp);
    out[(j * f.w + i) * 3] = tmp[0] / FIELD_SCALE;
    out[(j * f.w + i) * 3 + 1] = tmp[1] / FIELD_SCALE;
  }
  return out;
}

const liveMemo = new Map<string, { key: string; grid: FieldGrid }>();
registerFieldProvider({
  id: 'fluid',
  frame(field: VectorField, t: number, doc: PDDocument) {
    const node = doc.nodes.find((n) => n.id === field.fluid) as SceneNode | undefined;
    if (!node) return null;
    const sim = simFor(node);
    if (!sim) return null;
    const key = `${sim.meta.created}|${t}|${field.w}|${field.h}|${field.size.join(',')}`;
    const hit = liveMemo.get(field.id);
    if (hit && hit.key === key) return hit.grid;
    const grid = { w: field.w, h: field.h, data: velocityGrid(sim, field, t) };
    liveMemo.set(field.id, { key, grid });
    return grid;
  },
});

const seqMemo = new WeakMap<VectorField, { frames: unknown; decoded: Float32Array[] }>();
registerFieldProvider({
  id: 'fluidSeq',
  frame(field: VectorField, t: number) {
    const frames = field.frames as string[] | undefined;
    if (!Array.isArray(frames) || !frames.length) return null;
    let m = seqMemo.get(field);
    if (!m || m.frames !== frames) {
      m = { frames, decoded: [] };
      seqMemo.set(field, m);
    }
    const at = (k: number) => (m!.decoded[k] ??= decodeFloats(frames[k]));
    const x = (t - Number(field.frameStart ?? 0)) / Math.max(1, Number(field.frameStep ?? 1));
    const a = Math.max(0, Math.min(frames.length - 1, Math.floor(x)));
    const b = Math.min(frames.length - 1, a + 1);
    const k = Math.max(0, Math.min(1, x - a));
    const A = at(a);
    if (k === 0 || a === b) return { w: field.w, h: field.h, data: A };
    const B = at(b);
    const out = new Float32Array(A.length);
    for (let i = 0; i < A.length; i++) out[i] = A[i] + (B[i] - A[i]) * k;
    return { w: field.w, h: field.h, data: out };
  },
});
