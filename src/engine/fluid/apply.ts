/**
 * Applying a cached fluid to ink (no history at render time):
 *  - strokes stage: each baked sample p0 -> carry(sim, p0, t, landed) in the domain plane, scaled by
 *    strength x edge falloff (CPU, bake stage);
 *  - particles stage: per dot in the vertex stage (fluid.particle.wgsl.ts) from maps packed into the
 *    parameter buffer: the forward map at t and the backward maps of the stored frames the dots' landing
 *    times fall between, resampled to `particleResolution`.
 * "After drawn": a place lands when the draw-on head passes it (forces/age.ts head-time table);
 * "present from the start": ink is carried from the sim start.
 */
import { mat4 } from 'gl-matrix';
import { SAMPLE_FLOATS, S_POS, type BakedStroke } from '../bake/layout';
import { AGE_TABLE, NEVER } from '../forces/age';
import { C_BWD, C_FWD, carry, frameAt, samplePair, samplePairAt, type SimData } from './cache';
import type { SceneFluid } from './scene';
import { edgeWeight, gridDims } from './settings';

/** Head-pass frame at u from the age table (NEVER = not reached). Mirrors pdFlLanded in WGSL. */
export function landedAt(table: ArrayLike<number>, u: number): number {
  const f = Math.min(1, Math.max(0, u)) * (AGE_TABLE - 1);
  const i = Math.min(Math.floor(f), AGE_TABLE - 2);
  const a = table[i], b = table[i + 1];
  return a >= NEVER || b >= NEVER ? Math.max(a, b) : a + (b - a) * (f - i);
}

/** Displaced position of one world point (null = untouched). */
export function fluidPoint(f: SceneFluid, p: [number, number, number], t: number, landed: number | undefined, amount: number): [number, number, number] | null {
  if (!f.sim) return null;
  const I = f.inv;
  const x = I[0] * p[0] + I[4] * p[1] + I[8] * p[2] + I[12];
  const y = I[1] * p[0] + I[5] * p[1] + I[9] * p[2] + I[13];
  const W = f.domain.size[0], H = f.domain.size[1];
  const wgt = edgeWeight(f.settings, x / W + 0.5, y / H + 0.5) * amount;
  if (wgt === 0) return null;
  if (landed !== undefined && landed >= NEVER) return null;
  const [qx, qy] = carry(f.sim, x, y, t, landed);
  const dx = (qx - x) * wgt, dy = (qy - y) * wgt;
  if (dx === 0 && dy === 0) return null;
  const M = f.world;
  return [p[0] + M[0] * dx + M[4] * dy, p[1] + M[1] * dx + M[5] * dy, p[2] + M[2] * dx + M[6] * dy];
}

/** Strokes stage: displace baked samples (stroke-local, model = stroke model matrix). True when any sample moved. */
export function displaceByFluid(baked: BakedStroke, model: ArrayLike<number>, fluids: SceneFluid[], t: number, ages: ArrayLike<number>): boolean {
  const M = model;
  const Mi = mat4.invert(mat4.create(), M as mat4) ?? mat4.create();
  const d = baked.data, n = baked.count;
  let any = false;
  for (let i = 0; i < n; i++) {
    const o = i * SAMPLE_FLOATS + S_POS;
    const x = d[o], y = d[o + 1], z = d[o + 2];
    let p: [number, number, number] = [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
    const u = n > 1 ? i / (n - 1) : 0;
    let moved = false;
    for (const f of fluids) {
      const landed = f.settings.timing === 'afterDrawn' ? landedAt(ages, u) : undefined;
      const q = fluidPoint(f, p, t, landed, f.settings.strength * f.settings.strokeMul);
      if (q) {
        p = q;
        moved = true;
      }
    }
    if (!moved) continue;
    any = true;
    d[o] = Mi[0] * p[0] + Mi[4] * p[1] + Mi[8] * p[2] + Mi[12];
    d[o + 1] = Mi[1] * p[0] + Mi[5] * p[1] + Mi[9] * p[2] + Mi[13];
    d[o + 2] = Mi[2] * p[0] + Mi[6] * p[1] + Mi[10] * p[2] + Mi[14];
  }
  return any;
}

// ---- particle stage block
export const FL_HEADER_VEC4S = 18;
export const FL_MAX_BACK = 16;

/**
 * Stored frame indices the landing times of these strokes need (backward maps), at most FL_MAX_BACK
 * (evenly thinned beyond that). `ranges` = [first, last] landing frame per stroke.
 */
export function backFrames(sim: SimData, ranges: [number, number][], t: number): number[] {
  const m = sim.meta;
  const set = new Set<number>();
  for (const [lo0, hi0] of ranges) {
    const lo = Math.max(m.start, lo0), hi = Math.min(t, hi0, m.end);
    if (hi <= m.start || lo > hi) continue;
    const a = frameAt(m, lo).a, b = frameAt(m, hi).b;
    for (let k = a; k <= b; k++) set.add(k);
  }
  let list = [...set].sort((x, y) => x - y);
  if (list.length > FL_MAX_BACK) {
    const out: number[] = [];
    for (let i = 0; i < FL_MAX_BACK; i++) out.push(list[Math.round((i * (list.length - 1)) / (FL_MAX_BACK - 1))]);
    list = [...new Set(out)];
  }
  return list;
}

const frameTime = (sim: SimData, k: number) => (k >= sim.meta.count - 1 ? sim.meta.end : sim.meta.start + k * sim.meta.step);

const blockCache = new Map<string, Float32Array>();

/**
 * Map data of a particle block (everything after the header): forward map at t then the backward maps
 * of `frames` (stored frame indices), each pw x ph x 2 floats, displacement in domain units.
 */
export function particleMaps(sim: SimData, res: number, t: number, frames: number[]): { pw: number; ph: number; data: Float32Array; times: number[] } {
  const [pw, ph] = gridDims(sim.meta.domain.size, Math.min(res, Math.max(sim.meta.w, sim.meta.h)));
  const key = `${sim.meta.id}|${sim.meta.created}|${pw}|${t}|${frames.join(',')}`;
  const times = frames.map((k) => frameTime(sim, k));
  let data = blockCache.get(key);
  if (!data) {
    data = new Float32Array((1 + frames.length) * pw * ph * 2);
    const tmp: [number, number] = [0, 0];
    const sx = sim.meta.w / pw, sy = sim.meta.h / ph;
    for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
      const gx = (i + 0.5) * sx, gy = (j + 0.5) * sy;
      const o = (j * pw + i) * 2;
      samplePairAt(sim, t, C_FWD, gx, gy, tmp);
      data[o] = tmp[0];
      data[o + 1] = tmp[1];
      frames.forEach((k, m) => {
        samplePair(sim, k, C_BWD, gx, gy, tmp);
        const q = (1 + m) * pw * ph * 2 + o;
        data![q] = tmp[0];
        data![q + 1] = tmp[1];
      });
    }
    if (blockCache.size > 8) blockCache.delete(blockCache.keys().next().value!);
    blockCache.set(key, data);
  }
  return { pw, ph, data, times };
}

/** Full particle block: header + maps (floats). */
export function packParticleBlock(f: SceneFluid, t: number, frames: number[]): Float32Array {
  const sim = f.sim!;
  const maps = particleMaps(sim, f.settings.particleResolution, t, frames);
  const out = new Float32Array(FL_HEADER_VEC4S * 4 + maps.data.length);
  out[0] = maps.pw;
  out[1] = maps.ph;
  out[2] = maps.times.length;
  out[3] = sim.meta.start;
  out.set(f.inv, 8);
  out.set(f.world, 24);
  maps.times.forEach((ft, i) => (out[40 + i] = ft));
  out.set(maps.data, FL_HEADER_VEC4S * 4);
  return out;
}
