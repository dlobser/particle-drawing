/**
 * Fluid sim cache (spec "forces" > Fluid > Making it scrubbable). Per stored frame, per cache cell,
 * six half floats: velocity (units/s), forward displacement (units: where ink that started at this
 * cell centre at the start frame is now, minus the centre) and backward displacement (units: where the
 * ink now at this cell centre was at the start frame, minus the centre). Frames start, start + step, ...
 * (the end frame is always stored); in between the maps are interpolated.
 *
 * Positions are a lookup, never a simulation:
 *   ink present from the start:   p = forward[f](p0)
 *   ink that landed at frame b:   p = forward[f](backward[b](p0))
 * so any frame renders on its own (scrubbing, echoes, onion skin, accumulation).
 *
 * The node keeps only metadata (`node.sim: SimMeta`); the binary frames live in `simStore`, persisted
 * by io/sims.ts (project package `sims/<id>.bin`, browser autosave in OPFS).
 */
import { fromHalf } from './half';
import type { Domain } from './settings';

export const SIM_CHANNELS = 6;
export const C_VEL = 0, C_FWD = 2, C_BWD = 4;

export interface SimMeta {
  id: string;
  /** cache grid */
  w: number;
  h: number;
  /** solver grid */
  simW: number;
  simH: number;
  start: number;
  end: number;
  step: number;
  /** stored frames */
  count: number;
  /** domain the sim was run on (maps are in its cells) */
  domain: Domain;
  backend: 'gpu' | 'cpu';
  /** Input signatures at run time (stale.ts). */
  inputs?: unknown;
  /** First frame whose result no longer matches the inputs (null = up to date). */
  staleFrom: number | null;
  bytes: number;
  file: string;
  created: string;
}

export interface SimData {
  meta: SimMeta;
  /** count x w x h x SIM_CHANNELS halfs */
  data: Uint16Array;
}

/** Loaded caches by sim id. */
export const simStore = new Map<string, SimData>();
const listeners = new Set<() => void>();
export function onSimStoreChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
let storeVersion = 0;
export const simStoreVersion = () => storeVersion;
export function putSim(d: SimData): void {
  simStore.set(d.meta.id, d);
  storeVersion++;
  for (const l of listeners) l();
}
export function dropSim(id: string): void {
  if (simStore.delete(id)) {
    storeVersion++;
    for (const l of listeners) l();
  }
}

/** Frames stored for a range and step (the end frame always included). */
export function storedFrames(start: number, end: number, step: number): number[] {
  const out: number[] = [];
  for (let f = start; f < end; f += step) out.push(f);
  out.push(end);
  return out;
}

/** Bytes of a cache (half floats). */
export function estimateBytes(w: number, h: number, start: number, end: number, step: number): number {
  return storedFrames(start, end, Math.max(1, step)).length * w * h * SIM_CHANNELS * 2;
}

export function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(2)} GB`;
}

/** Stored frame index pair + weight for time t (clamped to the cached range). */
export function frameAt(m: SimMeta, t: number): { a: number; b: number; k: number } {
  if (t <= m.start) return { a: 0, b: 0, k: 0 };
  if (t >= m.end) return { a: m.count - 1, b: m.count - 1, k: 0 };
  const x = (t - m.start) / m.step;
  const a = Math.min(Math.floor(x), m.count - 1);
  const b = Math.min(a + 1, m.count - 1);
  const fa = m.start + a * m.step, fb = b === m.count - 1 ? m.end : m.start + b * m.step;
  return { a, b, k: fb > fa ? (t - fa) / (fb - fa) : 0 };
}

/** Bilinear sample of one channel pair of one stored frame at cache grid coords. */
export function samplePair(d: SimData, frame: number, ch: number, gx: number, gy: number, out: [number, number]): [number, number] {
  const { w, h } = d.meta;
  const fx = Math.min(w - 1, Math.max(0, gx - 0.5)), fy = Math.min(h - 1, Math.max(0, gy - 0.5));
  const i0 = Math.min(Math.floor(fx), w - 2 < 0 ? 0 : w - 2), j0 = Math.min(Math.floor(fy), h - 2 < 0 ? 0 : h - 2);
  const tx = fx - i0, ty = fy - j0;
  const base = frame * w * h * SIM_CHANNELS;
  const i1 = Math.min(i0 + 1, w - 1), j1 = Math.min(j0 + 1, h - 1);
  const D = d.data;
  for (let c = 0; c < 2; c++) {
    const at = (i: number, j: number) => fromHalf(D[base + (j * w + i) * SIM_CHANNELS + ch + c]);
    out[c] = (at(i0, j0) * (1 - tx) + at(i1, j0) * tx) * (1 - ty) + (at(i0, j1) * (1 - tx) + at(i1, j1) * tx) * ty;
  }
  return out;
}

/** Channel pair at time t (frames interpolated). */
export function samplePairAt(d: SimData, t: number, ch: number, gx: number, gy: number, out: [number, number] = [0, 0]): [number, number] {
  const { a, b, k } = frameAt(d.meta, t);
  samplePair(d, a, ch, gx, gy, out);
  if (k > 0 && b !== a) {
    const x = out[0], y = out[1];
    samplePair(d, b, ch, gx, gy, out);
    out[0] = x + (out[0] - x) * k;
    out[1] = y + (out[1] - y) * k;
  }
  return out;
}

/** Domain-local (relative to the domain centre, units) -> cache grid coords. */
export const toGrid = (m: SimMeta, x: number, y: number): [number, number] => [(x / m.domain.size[0] + 0.5) * m.w, (y / m.domain.size[1] + 0.5) * m.h];

/**
 * Where ink is at time t (domain-local, units, relative to the domain centre). `landed` = frame the ink
 * landed (After drawn; <= start or undefined = present from the start). Ink that has not landed yet
 * (landed >= t) stays where it is.
 */
export function carry(d: SimData, x: number, y: number, t: number, landed?: number): [number, number] {
  const m = d.meta;
  if (t <= m.start) return [x, y];
  if (landed !== undefined && landed >= t) return [x, y];
  const tmp: [number, number] = [0, 0];
  let qx = x, qy = y;
  if (landed !== undefined && landed > m.start) {
    const [gx, gy] = toGrid(m, x, y);
    samplePairAt(d, landed, C_BWD, gx, gy, tmp);
    qx += tmp[0];
    qy += tmp[1];
  }
  const [gx, gy] = toGrid(m, qx, qy);
  samplePairAt(d, t, C_FWD, gx, gy, tmp);
  return [qx + tmp[0], qy + tmp[1]];
}

/** Velocity (units/s) at time t, domain-local. */
export function velocityAt(d: SimData, x: number, y: number, t: number): [number, number] {
  const [gx, gy] = toGrid(d.meta, x, y);
  return samplePairAt(d, t, C_VEL, gx, gy);
}
