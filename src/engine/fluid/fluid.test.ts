import { describe, expect, it } from 'vitest';
import { carry, estimateBytes, frameAt, SIM_CHANNELS, storedFrames, type SimData } from './cache';
import { fromHalf, toHalf } from './half';
import { emptyMasks, stampSegment } from './raster';
import { edgeWeight, gridDims } from './settings';
import { CpuFluid, type StepParams } from './solver';
import { staleFrom, type SimInputs } from './stale';

const P = (o: Partial<StepParams> = {}): StepParams => ({
  dt: 1 / 24, viscosity: 0, vorticity: 0, damping: 0, buoyancy: 0, gravity: [0, 1], pressureIters: 40, macCormack: false, boundary: 'closed', ...o,
});

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);

describe('fluid half floats', () => {
  it('round-trips within half precision', () => {
    for (const v of [0, 1, -1, 0.5, 3.14159, -1234.5, 65504, 1e-5, 0.1]) {
      const r = fromHalf(toHalf(v));
      expect(Math.abs(r - v)).toBeLessThanOrEqual(Math.abs(v) * 1e-3 + 1e-7);
    }
    expect(fromHalf(toHalf(1e6))).toBe(Infinity);
  });
});

describe('fluid solver (CPU reference)', () => {
  it('projection removes most of the divergence', () => {
    const f = new CpuFluid(32, 32);
    for (let j = 0; j < 32; j++) for (let i = 0; i <= 32; i++) f.u[j * 33 + i] = Math.sin(Math.PI * i / 32) * 20 + Math.cos(3 * (j + 0.5) / 32) * 5;
    for (let j = 0; j <= 32; j++) for (let i = 0; i < 32; i++) f.v[j * 32 + i] = Math.sin(2 * Math.PI * j / 32 + 1) * Math.cos(Math.PI * (i + 0.5) / 32) * 20;
    f.enforceBoundary('closed');
    const before = rms(f.divergence('closed', new Float32Array(32 * 32)));
    f.project(3000, "closed");
    const after = rms(f.divergence('closed', new Float32Array(32 * 32)));
    expect(before).toBeGreaterThan(0.5);
    expect(after).toBeLessThan(before * 0.02);
  });

  it('walls block flow: no ink crosses a wall', () => {
    const w = 48, h = 32;
    const f = new CpuFluid(w, h);
    const m = emptyMasks(w * h);
    const wt = new Float32Array(w * h);
    // emitter pushing right on the left, vertical wall at x = 30
    stampSegment(m, w, h, { ax: 6, ay: 6, bx: 6, by: 26, r: 2, sx: 1, sy: 0, mag: 600 }, 'emitter', 'sideways', wt);
    stampSegment(m, w, h, { ax: 30, ay: -2, bx: 30, by: 34, r: 1.5, sx: 1, sy: 0, mag: 0 }, 'wall', 'along', wt);
    f.solid.set(m.solid); f.emitX.set(m.emitX); f.emitY.set(m.emitY); f.emitD.set(m.emitD);
    for (let s = 0; s < 60; s++) f.step(P({ vorticity: 1 }));
    let moved = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < 28; i++) {
      const k = j * w + i;
      expect(f.fx[k]).toBeLessThan(30);
      if (Math.abs(f.fx[k] - (i + 0.5)) > 1) moved++;
      // backward map never points across the wall either
    }
    expect(moved).toBeGreaterThan(20);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (f.solid[j * w + i] > 0.5) expect(f.u[j * (w + 1) + i]).toBe(0);
  });

  it('is deterministic: a re-run gives identical bits', () => {
    const run = () => {
      const f = new CpuFluid(24, 24);
      const m = emptyMasks(24 * 24);
      stampSegment(m, 24, 24, { ax: 4, ay: 12, bx: 20, by: 12, r: 2, sx: 0, sy: 1, mag: 300 }, 'emitter', 'along', new Float32Array(24 * 24));
      f.emitX.set(m.emitX); f.emitY.set(m.emitY); f.emitD.set(m.emitD);
      for (let s = 0; s < 20; s++) f.step(P({ vorticity: 3, viscosity: 2, macCormack: true, buoyancy: 10, damping: 0.3 }));
      return [f.u, f.v, f.fx, f.fy, f.bdx, f.bdy].map((a) => Array.from(new Uint32Array(a.buffer)));
    };
    expect(run()).toEqual(run());
  });

  it('forward and backward maps are (roughly) inverse', () => {
    const f = new CpuFluid(32, 32);
    // solid-body rotation about the centre
    for (let j = 0; j < 32; j++) for (let i = 0; i <= 32; i++) f.u[j * 33 + i] = -(j + 0.5 - 16) * 0.5;
    for (let j = 0; j <= 32; j++) for (let i = 0; i < 32; i++) f.v[j * 32 + i] = (i + 0.5 - 16) * 0.5;
    const u0 = f.u.slice(), v0 = f.v.slice();
    for (let s = 0; s < 12; s++) {
      f.u.set(u0); f.v.set(v0);
      f.advectMaps(1 / 24, 'closed');
    }
    // particle starting at (20.5, 16.5) went to F; backward map at F points back near the start
    const k = 16 * 32 + 20;
    const x = f.fx[k], y = f.fy[k];
    expect(Math.hypot(x - 20.5, y - 16.5)).toBeGreaterThan(0.5);
    const bx = x + f.sample(f.bdx, x, y, false), by = y + f.sample(f.bdy, x, y, false);
    expect(Math.hypot(bx - 20.5, by - 16.5)).toBeLessThan(0.6);
  });
});

describe('fluid cache', () => {
  it('stores frames with a step and always the end', () => {
    expect(storedFrames(0, 10, 3)).toEqual([0, 3, 6, 9, 10]);
    expect(estimateBytes(256, 256, 0, 239, 1)).toBe(240 * 256 * 256 * 6 * 2);
    // spec: 240 frames at 256 x 256 ~ 190 MB
    expect(estimateBytes(256, 256, 0, 239, 1) / 1e6).toBeGreaterThan(180);
  });

  it('carries ink through forward and backward maps', () => {
    const w = 4, h = 4;
    const meta = { id: 's', w, h, simW: w, simH: h, start: 0, end: 2, step: 1, count: 3, domain: { surface: 'p', center: [0, 0] as [number, number], size: [40, 40] as [number, number] },
      backend: 'cpu' as const, staleFrom: null, bytes: 0, file: '', created: '' };
    const data = new Uint16Array(3 * w * h * SIM_CHANNELS);
    // frame f: forward displacement = (5 f, 0) units; backward = (-5 f, 0)
    for (let f = 0; f < 3; f++) for (let k = 0; k < w * h; k++) {
      const o = (f * w * h + k) * SIM_CHANNELS;
      data[o + 2] = toHalf(5 * f);
      data[o + 4] = toHalf(-5 * f);
    }
    const d: SimData = { meta, data };
    expect(carry(d, 1, 2, 0)).toEqual([1, 2]);
    expect(carry(d, 1, 2, 2)).toEqual([11, 2]);
    expect(carry(d, 1, 2, 1.5)).toEqual([8.5, 2]);
    // landed at frame 1: back to the origin (-5) then forward to frame 2 (+10)
    expect(carry(d, 1, 2, 2, 1)).toEqual([6, 2]);
    // not landed yet: stays
    expect(carry(d, 1, 2, 1, 1.5)).toEqual([1, 2]);
    expect(frameAt(meta, 5)).toEqual({ a: 2, b: 2, k: 0 });
  });
});

describe('fluid settings and stale', () => {
  it('grid dims keep square cells', () => {
    expect(gridDims([1920, 1080], 256)).toEqual([256, 144]);
    expect(gridDims([100, 200], 64)).toEqual([32, 64]);
  });
  it('edge falloff', () => {
    expect(edgeWeight({ falloff: 'none', falloffWidth: 0.1 }, 0.01, 0.5)).toBe(1);
    expect(edgeWeight({ falloff: 'linear', falloffWidth: 0.1 }, 0.05, 0.5)).toBeCloseTo(0.5);
    expect(edgeWeight({ falloff: 'smooth', falloffWidth: 0.1 }, 1.2, 0.5)).toBe(0);
  });
  it('stale from the first affected frame', () => {
    const base: SimInputs = { settings: 'a', domain: 'd', forces: '', strokes: { s1: ['x', 10], s2: ['y', 30] } };
    expect(staleFrom(base, base, 0)).toBeNull();
    expect(staleFrom(base, { ...base, strokes: { ...base.strokes, s2: ['z', 30] } }, 0)).toBe(30);
    expect(staleFrom(base, { ...base, strokes: { s1: ['x', 10] } }, 0)).toBe(30);
    expect(staleFrom(base, { ...base, strokes: { ...base.strokes, s3: ['n', 5] } }, 8)).toBe(8);
    expect(staleFrom(base, { ...base, settings: 'b' }, 4)).toBe(4);
    expect(staleFrom(undefined, base, 4)).toBe(4);
  });
});
