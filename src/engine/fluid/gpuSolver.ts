/**
 * WebGPU compute fluid solver: the CpuFluid kernels (solver.ts) in WGSL (fluid.wgsl.ts). All grids share
 * one storage buffer; each dispatch gets its own 256-byte uniform block (dynamic offset). Inputs (masks,
 * body forces) are uploaded once per frame; `read()` copies the cell velocity and maps to a staging
 * buffer and maps it. A fixed sequence of dispatches per step makes re-runs bit-identical on one machine.
 */
import type { Masks } from './raster';
import type { FluidBackend, SimFields } from './run';
import { VISC_ITERS, type StepParams } from './solver';
import { FLUID_WGSL } from './fluid.wgsl';

const SLOT = 256;
const KERNELS = ['cellsForce', 'facesAdd', 'boundary', 'advectFace', 'macCorrect', 'copyArr', 'scaleArr', 'viscJacobi', 'cellVel', 'curl',
  'vortForce', 'divergence', 'jacobi', 'projectFaces', 'densAdvect', 'mapBack', 'mapFwd'] as const;
type Kernel = (typeof KERNELS)[number];

interface Op {
  k: Kernel;
  /** uniform overrides */
  u: Partial<Record<'mode' | 'dt' | 'a' | 'count' | 'src' | 'dst' | 'aux' | 'aux2' | 'damp', number>>;
}

const pipelineCache = new WeakMap<GPUDevice, { layout: GPUBindGroupLayout; pipes: Map<Kernel, GPUComputePipeline> }>();

function pipelines(device: GPUDevice) {
  let hit = pipelineCache.get(device);
  if (hit) return hit;
  const layout = device.createBindGroupLayout({
    label: 'fluid',
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 128 } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    ],
  });
  const module = device.createShaderModule({ label: 'fluid kernels', code: FLUID_WGSL });
  const pl = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const pipes = new Map<Kernel, GPUComputePipeline>();
  for (const k of KERNELS) pipes.set(k, device.createComputePipeline({ label: `fluid ${k}`, layout: pl, compute: { module, entryPoint: k } }));
  hit = { layout, pipes };
  pipelineCache.set(device, hit);
  return hit;
}

export class GpuFluid implements FluidBackend {
  kind = 'gpu' as const;
  private buf: GPUBuffer;
  private uni: GPUBuffer | null = null;
  private uniSlots = 0;
  private staging: GPUBuffer;
  private bind: GPUBindGroup | null = null;
  private off: Record<string, number> = {};
  private nU: number; private nV: number; private n: number;
  private ops: Op[] | null = null;
  private opsKey = '';
  private p: ReturnType<typeof pipelines>;

  constructor(private device: GPUDevice, readonly w: number, readonly h: number) {
    this.p = pipelines(device);
    this.n = w * h;
    this.nU = (w + 1) * h;
    this.nV = w * (h + 1);
    const sizes: [string, number][] = [
      ['U', this.nU], ['V', this.nV], ['UT', this.nU], ['VT', this.nV], ['UT2', this.nU], ['VT2', this.nV],
      ['P', this.n], ['Q', this.n], ['DIV', this.n], ['DENS', this.n], ['DT', this.n], ['SOLID', this.n],
      ['EX', this.n], ['EY', this.n], ['ED', this.n], ['BX', this.n], ['BY', this.n], ['C1', this.n], ['C2', this.n], ['C3', this.n],
      ['BDX', this.n], ['BDY', this.n], ['BDXT', this.n], ['BDYT', this.n], ['FX', this.n], ['FY', this.n],
    ];
    let o = 0;
    for (const [name, len] of sizes) {
      this.off[name] = o;
      o += Math.ceil(len / 64) * 64;
    }
    const total = o * 4;
    if (total > device.limits.maxStorageBufferBindingSize) throw new Error('Fluid grid too large for this GPU');
    this.buf = device.createBuffer({ label: 'fluid grids', size: total, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    this.staging = device.createBuffer({ label: 'fluid readback', size: this.n * 6 * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.resetMaps();
  }

  setInputs(m: Masks, bx: Float32Array, by: Float32Array): void {
    const q = this.device.queue;
    const put = (name: string, a: Float32Array) => q.writeBuffer(this.buf, this.off[name] * 4, a.buffer, a.byteOffset, a.byteLength);
    put('SOLID', m.solid);
    put('EX', m.emitX);
    put('EY', m.emitY);
    put('ED', m.emitD);
    put('BX', bx);
    put('BY', by);
  }

  resetMaps(): void {
    const fx = new Float32Array(this.n), fy = new Float32Array(this.n);
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      fx[j * this.w + i] = i + 0.5;
      fy[j * this.w + i] = j + 0.5;
    }
    const z = new Float32Array(this.n);
    const q = this.device.queue;
    q.writeBuffer(this.buf, this.off.FX * 4, fx);
    q.writeBuffer(this.buf, this.off.FY * 4, fy);
    q.writeBuffer(this.buf, this.off.BDX * 4, z);
    q.writeBuffer(this.buf, this.off.BDY * 4, z);
  }

  /** The dispatch list for one step (mirrors CpuFluid.step). */
  private buildOps(P: StepParams): Op[] {
    const o = this.off;
    const ops: Op[] = [];
    const op = (k: Kernel, u: Op['u'] = {}) => ops.push({ k, u });
    const copy = (src: string, dst: string, count: number) => op('copyArr', { src: o[src], dst: o[dst], count });
    op('cellsForce', { src: o.C1, aux: o.C2 });
    op('facesAdd', { src: o.C1, aux: o.C2 });
    op('boundary');
    // advect
    op('advectFace', { mode: 0, a: P.dt, src: o.U, dst: o.UT });
    op('advectFace', { mode: 1, a: P.dt, src: o.V, dst: o.VT });
    if (P.macCormack) {
      op('advectFace', { mode: 0, a: -P.dt, src: o.UT, dst: o.UT2 });
      op('advectFace', { mode: 1, a: -P.dt, src: o.VT, dst: o.VT2 });
      op('macCorrect', { mode: 0, src: o.U, aux: o.UT, dst: o.UT2 });
      op('macCorrect', { mode: 1, src: o.V, aux: o.VT, dst: o.VT2 });
      copy('UT2', 'U', this.nU);
      copy('VT2', 'V', this.nV);
    } else {
      copy('UT', 'U', this.nU);
      copy('VT', 'V', this.nV);
    }
    op('boundary');
    if (P.viscosity > 0) {
      const a = P.viscosity * P.dt;
      copy('U', 'UT2', this.nU);
      copy('V', 'VT2', this.nV);
      for (let it = 0; it < VISC_ITERS; it++) {
        // CPU: both components read the previous iterate, then swap; same here (U <-> UT ping-pong)
        const even = it % 2 === 0;
        op('viscJacobi', { mode: 0, a, src: even ? o.U : o.UT, dst: even ? o.UT : o.U, aux: o.UT2 });
        op('viscJacobi', { mode: 1, a, src: even ? o.V : o.VT, dst: even ? o.VT : o.V, aux: o.VT2 });
      }
      if (VISC_ITERS % 2 === 1) {
        copy('UT', 'U', this.nU);
        copy('VT', 'V', this.nV);
      }
      op('boundary');
    }
    if (P.vorticity > 0) {
      op('cellVel', { src: o.C1, aux: o.C2 });
      op('curl', { src: o.C1, aux: o.C2 });
      op('vortForce', { src: o.C1, aux: o.C2 });
      op('facesAdd', { src: o.C1, aux: o.C2 });
      op('boundary');
    }
    // projection
    op('boundary');
    op('divergence');
    for (let it = 0; it < P.pressureIters; it++) op('jacobi', it % 2 === 0 ? { src: o.P, dst: o.Q } : { src: o.Q, dst: o.P });
    if (P.pressureIters % 2 === 1) copy('Q', 'P', this.n);
    op('projectFaces');
    op('boundary');
    // damping, smoke
    const damp = Math.exp(-P.damping * P.dt);
    op('scaleArr', { dst: o.U, count: this.nU, damp });
    op('scaleArr', { dst: o.V, count: this.nV, damp });
    op('densAdvect', { dst: o.DT, damp });
    copy('DT', 'DENS', this.n);
    // maps
    op('mapBack', { src: o.BDX, aux: o.BDY, dst: o.BDXT, aux2: o.BDYT });
    copy('BDXT', 'BDX', this.n);
    copy('BDYT', 'BDY', this.n);
    op('mapFwd', { src: o.FX, aux: o.FY });
    return ops;
  }

  private writeUniforms(P: StepParams, ops: Op[]) {
    const need = ops.length;
    if (!this.uni || this.uniSlots < need) {
      this.uni?.destroy();
      this.uniSlots = need;
      this.uni = this.device.createBuffer({ label: 'fluid params', size: need * SLOT, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.bind = this.device.createBindGroup({
        layout: this.p.layout,
        entries: [{ binding: 0, resource: { buffer: this.uni, size: 128 } }, { binding: 1, resource: { buffer: this.buf } }],
      });
    }
    const data = new ArrayBuffer(need * SLOT);
    const o = this.off;
    const bnd = P.boundary === 'closed' ? 0 : P.boundary === 'open' ? 1 : 2;
    ops.forEach((op, i) => {
      const U = new Uint32Array(data, i * SLOT, 32);
      const F = new Float32Array(data, i * SLOT, 32);
      U[0] = this.w; U[1] = this.h; U[2] = bnd; U[3] = op.u.mode ?? 0;
      F[4] = op.u.dt ?? P.dt; F[5] = op.u.a ?? 0; F[6] = P.vorticity; F[7] = op.u.damp ?? 1;
      F[8] = P.buoyancy; F[9] = P.gravity[0]; F[10] = P.gravity[1]; U[11] = op.u.count ?? 0;
      U[12] = op.u.src ?? 0; U[13] = op.u.dst ?? 0; U[14] = op.u.aux ?? 0; U[15] = op.u.aux2 ?? 0;
      U[16] = o.U; U[17] = o.V; U[18] = o.SOLID; U[19] = o.DENS;
      U[20] = o.EX; U[21] = o.EY; U[22] = o.ED; U[23] = o.BX;
      U[24] = o.BY; U[25] = o.P; U[26] = o.DIV; U[27] = o.C3;
    });
    this.device.queue.writeBuffer(this.uni!, 0, data);
  }

  step(P: StepParams): void {
    const key = JSON.stringify(P);
    if (key !== this.opsKey || !this.ops) {
      this.ops = this.buildOps(P);
      this.writeUniforms(P, this.ops);
      this.opsKey = key;
    }
    const enc = this.device.createCommandEncoder({ label: 'fluid step' });
    const pass = enc.beginComputePass({ label: 'fluid step' });
    const gx = Math.ceil((this.w + 1) / 8), gy = Math.ceil((this.h + 1) / 8);
    this.ops.forEach((op, i) => {
      pass.setPipeline(this.p.pipes.get(op.k)!);
      pass.setBindGroup(0, this.bind!, [i * SLOT]);
      pass.dispatchWorkgroups(gx, gy);
    });
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  async read(): Promise<SimFields> {
    // cell velocity into C1/C2 (one extra dispatch with its own uniform buffer)
    const tmp = this.device.createBuffer({ size: SLOT, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const U = new Uint32Array(32);
    const o = this.off;
    U[0] = this.w; U[1] = this.h; U[12] = o.C1; U[14] = o.C2; U[16] = o.U; U[17] = o.V;
    this.device.queue.writeBuffer(tmp, 0, U);
    const bind = this.device.createBindGroup({ layout: this.p.layout, entries: [{ binding: 0, resource: { buffer: tmp, size: 128 } }, { binding: 1, resource: { buffer: this.buf } }] });
    const enc = this.device.createCommandEncoder({ label: 'fluid read' });
    const pass = enc.beginComputePass();
    pass.setPipeline(this.p.pipes.get('cellVel')!);
    pass.setBindGroup(0, bind, [0]);
    pass.dispatchWorkgroups(Math.ceil((this.w + 1) / 8), Math.ceil((this.h + 1) / 8));
    pass.end();
    const parts = ['C1', 'C2', 'FX', 'FY', 'BDX', 'BDY'];
    parts.forEach((name, i) => enc.copyBufferToBuffer(this.buf, o[name] * 4, this.staging, i * this.n * 4, this.n * 4));
    this.device.queue.submit([enc.finish()]);
    await this.staging.mapAsync(GPUMapMode.READ);
    const all = new Float32Array(this.staging.getMappedRange().slice(0));
    this.staging.unmap();
    tmp.destroy();
    const part = (i: number) => all.subarray(i * this.n, (i + 1) * this.n);
    return { u: part(0), v: part(1), fx: part(2), fy: part(3), bdx: part(4), bdy: part(5) };
  }

  destroy(): void {
    this.buf.destroy();
    this.uni?.destroy();
    this.staging.destroy();
  }
}

/** Factory for runSim's `gpu` option. */
export const gpuBackend = (device: GPUDevice) => (w: number, h: number): FluidBackend => new GpuFluid(device, w, h);
