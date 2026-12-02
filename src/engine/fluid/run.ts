/**
 * Run sim (spec "forces" > Fluid): simulate the frame range once (fixed time step per frame, sub-steps)
 * and store velocity + forward/backward maps per stored frame at half precision. Keyed settings
 * (emitter strength, viscosity, ...) are sampled every frame from the evaluated scene. Pre-roll frames
 * run before the start without being stored; the maps start (identity) at the start frame.
 * Progress per frame; cancel with an AbortSignal. GPU (gpuSolver.ts) when a device is given, else CPU.
 */
import { mat4 } from 'gl-matrix';
import type { Id, PDDocument, SceneNode } from '../../core/types';
import { evaluateScene, type EvaluatedScene } from '../evaluate';
import { NO_AGE, sumForces, type V3 } from '../forces/math';
import { prepareForces } from '../forces/prepare';
import { estimateBytes, SIM_CHANNELS, storedFrames, type SimData, type SimMeta } from './cache';
import { toHalf } from './half';
import { rasterize, type Masks } from './raster';
import { domainWorld, fluidDomain, fluidSettings, gridDims, type Domain, type FluidSettings } from './settings';
import { CpuFluid, type StepParams } from './solver';
import { simInputs } from './stale';

/** Solver grids read back after a frame (sim resolution). */
export interface SimFields {
  u: Float32Array; v: Float32Array;
  fx: Float32Array; fy: Float32Array;
  bdx: Float32Array; bdy: Float32Array;
}

export interface FluidBackend {
  kind: 'gpu' | 'cpu';
  setInputs(m: Masks, bodyX: Float32Array, bodyY: Float32Array): void;
  step(p: StepParams): void;
  resetMaps(): void;
  read(): Promise<SimFields>;
  destroy(): void;
}

export class CpuBackend implements FluidBackend {
  kind = 'cpu' as const;
  readonly f: CpuFluid;
  constructor(w: number, h: number) {
    this.f = new CpuFluid(w, h);
  }
  setInputs(m: Masks, bx: Float32Array, by: Float32Array) {
    this.f.solid.set(m.solid);
    this.f.emitX.set(m.emitX);
    this.f.emitY.set(m.emitY);
    this.f.emitD.set(m.emitD);
    this.f.bodyX.set(bx);
    this.f.bodyY.set(by);
  }
  step(p: StepParams) {
    this.f.step(p);
  }
  resetMaps() {
    this.f.resetMaps();
  }
  async read(): Promise<SimFields> {
    const f = this.f;
    const [u, v] = f.cellVelocity();
    return { u, v, fx: f.fx.slice(), fy: f.fy.slice(), bdx: f.bdx.slice(), bdy: f.bdy.slice() };
  }
  destroy() {}
}

export interface RunOptions {
  /** Create the GPU backend (gpuSolver.ts); omitted or failing -> CPU. */
  gpu?: (w: number, h: number) => FluidBackend | null;
  onProgress?(done: number, total: number, frame: number): void;
  signal?: AbortSignal;
  /** Yield to the event loop when this long (ms) has passed since the last yield. Default 30. */
  yieldMs?: number;
}

export interface RunPlan {
  start: number;
  end: number;
  step: number;
  simW: number;
  simH: number;
  w: number;
  h: number;
  bytes: number;
  frames: number[];
}

export function planRun(doc: PDDocument, node: SceneNode): RunPlan {
  const s = fluidSettings(node, doc);
  const d = fluidDomain(node);
  const [simW, simH] = gridDims(d.size, s.resolution);
  const [w, h] = s.cacheResolution > 0 ? gridDims(d.size, Math.min(s.cacheResolution, s.resolution)) : [simW, simH];
  const start = s.startFrame, end = Math.max(s.startFrame + 1, s.endFrame);
  return { start, end, step: s.frameStep, simW, simH, w, h, bytes: estimateBytes(w, h, start, end, s.frameStep), frames: storedFrames(start, end, s.frameStep) };
}

export function stepParams(s: FluidSettings, fps: number, cellsPerUnit: number): StepParams {
  const a = (s.gravityAngle * Math.PI) / 180;
  return {
    dt: (s.timeScale / Math.max(fps, 1e-6)) / s.substeps,
    viscosity: s.viscosity,
    vorticity: s.vorticity,
    damping: s.damping,
    buoyancy: s.buoyancy * cellsPerUnit,
    gravity: [Math.cos(a), Math.sin(a)],
    pressureIters: s.pressureIters,
    macCormack: s.macCormack,
    boundary: s.boundary,
  };
}

/** Scene forces sampled on a coarse grid over the domain, as body acceleration (cells/s²), upsampled. */
export function forceInput(doc: PDDocument, scene: EvaluatedScene, d: Domain, w: number, h: number, gain: number): [Float32Array, Float32Array] {
  const bx = new Float32Array(w * h), by = new Float32Array(w * h);
  if (gain <= 0) return [bx, by];
  const frame = prepareForces(doc, scene);
  const slots = frame.forces.filter((f) => f.target !== 'particles').map((f) => f.strokeSlot);
  if (!slots.length) return [bx, by];
  const DW = domainWorld(scene.worldMatrices.get(d.surface), d);
  const inv = mat4.invert(mat4.create(), DW) ?? mat4.create();
  const C = 24;
  const cx = new Float32Array(C * C), cy = new Float32Array(C * C);
  const fps = scene.settings.fps || 24;
  const normal: V3 = [DW[8], DW[9], DW[10]];
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
    const lx = ((i + 0.5) / C - 0.5) * d.size[0], ly = ((j + 0.5) / C - 0.5) * d.size[1];
    const p: V3 = [DW[0] * lx + DW[4] * ly + DW[12], DW[1] * lx + DW[5] * ly + DW[13], DW[2] * lx + DW[6] * ly + DW[14]];
    const dp = sumForces(slots, p, scene.time, fps, { u: 0, age: NO_AGE, tangent: [1, 0, 0], normal });
    // world displacement -> domain-local direction
    cx[j * C + i] = inv[0] * dp[0] + inv[4] * dp[1] + inv[8] * dp[2];
    cy[j * C + i] = inv[1] * dp[0] + inv[5] * dp[1] + inv[9] * dp[2];
  }
  const kx = (gain * w) / d.size[0], ky = (gain * h) / d.size[1];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const gx = Math.min(C - 1, Math.max(0, ((i + 0.5) / w) * C - 0.5)), gy = Math.min(C - 1, Math.max(0, ((j + 0.5) / h) * C - 0.5));
    const i0 = Math.min(Math.floor(gx), C - 2), j0 = Math.min(Math.floor(gy), C - 2);
    const tx = gx - i0, ty = gy - j0;
    const at = (a: Float32Array) => (a[j0 * C + i0] * (1 - tx) + a[j0 * C + i0 + 1] * tx) * (1 - ty) + (a[(j0 + 1) * C + i0] * (1 - tx) + a[(j0 + 1) * C + i0 + 1] * tx) * ty;
    bx[j * w + i] = at(cx) * kx;
    by[j * w + i] = at(cy) * ky;
  }
  return [bx, by];
}

/** Bilinear sample of a sim-resolution array at sim grid coords (clamped). */
function sampleSim(a: Float32Array, w: number, h: number, x: number, y: number): number {
  const fx = Math.min(w - 1, Math.max(0, x - 0.5)), fy = Math.min(h - 1, Math.max(0, y - 0.5));
  const i0 = Math.min(Math.floor(fx), Math.max(0, w - 2)), j0 = Math.min(Math.floor(fy), Math.max(0, h - 2));
  const i1 = Math.min(i0 + 1, w - 1), j1 = Math.min(j0 + 1, h - 1);
  const tx = fx - i0, ty = fy - j0;
  return (a[j0 * w + i0] * (1 - tx) + a[j0 * w + i1] * tx) * (1 - ty) + (a[j1 * w + i0] * (1 - tx) + a[j1 * w + i1] * tx) * ty;
}

/** Sim fields -> one cache frame (half floats, units). */
export function encodeFrame(f: SimFields, simW: number, simH: number, w: number, h: number, d: Domain, out: Uint16Array, offset: number): void {
  const ux = d.size[0] / simW, uy = d.size[1] / simH;
  const fdx = new Float32Array(simW * simH), fdy = new Float32Array(simW * simH);
  for (let j = 0; j < simH; j++) for (let i = 0; i < simW; i++) {
    const k = j * simW + i;
    fdx[k] = f.fx[k] - (i + 0.5);
    fdy[k] = f.fy[k] - (j + 0.5);
  }
  const same = w === simW && h === simH;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = offset + (j * w + i) * SIM_CHANNELS;
    const k = j * simW + i;
    const x = ((i + 0.5) * simW) / w, y = ((j + 0.5) * simH) / h;
    const s = (a: Float32Array) => (same ? a[k] : sampleSim(a, simW, simH, x, y));
    out[o] = toHalf(s(f.u) * ux);
    out[o + 1] = toHalf(s(f.v) * uy);
    out[o + 2] = toHalf(s(fdx) * ux);
    out[o + 3] = toHalf(s(fdy) * uy);
    out[o + 4] = toHalf(s(f.bdx) * ux);
    out[o + 5] = toHalf(s(f.bdy) * uy);
  }
}

/** Yield to the event loop without timer clamping (hidden tabs clamp setTimeout to 1 s). */
function yieldToUi(): Promise<void> {
  if (typeof MessageChannel === 'undefined') return new Promise((r) => setTimeout(r, 0));
  return new Promise((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      r();
    };
    c.port2.postMessage(0);
  });
}

export class SimCancelled extends Error {
  constructor() {
    super('Sim cancelled');
  }
}

export async function runSim(doc: PDDocument, nodeId: Id, opts: RunOptions = {}): Promise<SimData> {
  const docNode = doc.nodes.find((n) => n.id === nodeId);
  if (!docNode || docNode.type !== 'fluid') throw new Error('No fluid node');
  const plan = planRun(doc, docNode);
  const s0 = fluidSettings(docNode, doc);
  const domain = fluidDomain(docNode);
  const { simW, simH, w, h } = plan;
  let backend: FluidBackend | null = null;
  try {
    backend = opts.gpu?.(simW, simH) ?? null;
  } catch (e) {
    console.warn('[fluid] GPU solver unavailable, using CPU', e);
    backend = null;
  }
  backend ??= new CpuBackend(simW, simH);
  const data = new Uint16Array(plan.frames.length * w * h * SIM_CHANNELS);
  const stored = new Map(plan.frames.map((f, i) => [f, i]));
  const first = plan.start - s0.preRoll;
  const total = plan.end - first + 1;
  const cellsPerUnit = simW / domain.size[0];
  let lastYield = performance.now();
  try {
    for (let f = first; f <= plan.end; f++) {
      if (opts.signal?.aborted) throw new SimCancelled();
      if (f === plan.start) backend.resetMaps();
      const idx = stored.get(f);
      if (idx !== undefined) encodeFrame(await backend.read(), simW, simH, w, h, domain, data, idx * w * h * SIM_CHANNELS);
      if (f < plan.end) {
        const scene = evaluateScene(doc, f);
        const node = scene.nodes.get(nodeId) ?? docNode;
        const s = fluidSettings(node, doc);
        const masks = rasterize(doc, scene, domain, simW, simH, s.emitterStrength);
        const [bx, by] = forceInput(doc, scene, domain, simW, simH, s.forceInput);
        backend.setInputs(masks, bx, by);
        const P = stepParams({ ...s, substeps: s0.substeps, boundary: s0.boundary }, scene.settings.fps || 24, cellsPerUnit);
        for (let k = 0; k < s0.substeps; k++) backend.step(P);
      }
      opts.onProgress?.(f - first + 1, total, f);
      if (performance.now() - lastYield > (opts.yieldMs ?? 30)) {
        await yieldToUi();
        lastYield = performance.now();
      }
    }
  } finally {
    backend.destroy();
  }
  const meta: SimMeta = {
    id: `sim_${nodeId}`,
    w, h, simW, simH,
    start: plan.start, end: plan.end, step: plan.step, count: plan.frames.length,
    domain, backend: backend.kind,
    inputs: simInputs(doc, docNode, s0.forceInput > 0),
    staleFrom: null,
    bytes: data.byteLength,
    file: `sims/sim_${nodeId}.bin`,
    created: new Date().toISOString(),
  };
  return { meta, data };
}
