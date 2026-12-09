/**
 * Particle line style: instanced dots from (stroke record, dot index, seed). One instanced draw per
 * draw group (passes/drawList.ts). By default a compute pre-pass (dotpass/) evaluates every dot once
 * into a dot buffer and the vertex stage only expands quads; `particlePath.mode = 'vertex'` switches
 * back to evaluating each dot in the vertex stage (4x per dot), kept for comparison.
 */
import { vec4 } from 'gl-matrix';
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import { BackgroundComputePipeline, GrowableBuffer, PipelineSet, STROKE_REC_WORDS, uploadRecords, writeStrokeRec } from '../gpu/records';
import { runsByGroup } from '../passes/drawList';
import { PLOOK_WORDS, estimateFill, flagsWithRefWidth, packParticleLook, planDots, referenceWidth } from './particlePlan';
import { CORNER_FLOATS, MAX_CORNERS_PER_STROKE, packCorners, planCaps, type Corner } from './particleEnds';
import { cornersForItem } from './particleCorners';
import { particleShader } from './particleShader';
import { DOT_BYTES, DOT_WORKGROUP, dotComputeShader, dotRenderShader } from '../dotpass/dotShader';
import { registerRenderStyle, type FrameInfo, type GpuShared, type StyleItem, type StyleRenderer } from './registry';

const OWNER = 'style:particles';

/** Dot evaluation path (bench / comparison switch). */
export const particlePath: { mode: 'compute' | 'vertex' } = { mode: 'compute' };

class ParticleRenderer implements StyleRenderer {
  private pipelines: PipelineSet;
  private records: GrowableBuffer;
  private params: GrowableBuffer;
  /** Round-join corners of every stroke (particleEnds.ts), 3 vec4 each; StrokeRec.pad3 points into it. */
  private corners: GrowableBuffer;
  private bindGroup: GPUBindGroup | null = null;
  private layout: GPUBindGroupLayout;
  private runs = new Map<number, { first: number; count: number; blend: string }>();
  private total = 0;
  private fill = 0;
  // compute pre-pass (dotpass/)
  private dots: GrowableBuffer;
  /** Pre-pass variants: without modifier hooks (strokes with param slot 0) and with them. */
  private dotCompute: { plain: GPUComputePipeline; full: BackgroundComputePipeline };
  private ranges: { plain: GPUBuffer; full: GPUBuffer };
  private fullRange: [number, number] = [0, 0];
  private computeBindFull: GPUBindGroup | null = null;
  private dotPipelines: PipelineSet;
  private computeLayout: GPUBindGroupLayout;
  private renderLayout: GPUBindGroupLayout;
  private computeBind: GPUBindGroup | null = null;
  private renderBind: GPUBindGroup | null = null;
  private mode: 'compute' | 'vertex' = 'compute';

  constructor(private gpu: GpuShared) {
    const { device } = gpu;
    this.records = new GrowableBuffer(device, 'particle records', 112 * 256);
    this.params = new GrowableBuffer(device, 'particle looks', PLOOK_WORDS * 4 * 32);
    this.corners = new GrowableBuffer(device, 'particle corners', CORNER_FLOATS * 4 * 64);
    this.layout = device.createBindGroupLayout({
      label: 'particle group 1',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    const module = device.createShaderModule({
      label: 'particles',
      code: particleShader(gpu.commonWgsl, gpu.modifierWgsl.code, gpu.modifierWgsl.apply),
    });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [gpu.frameLayout, this.layout] });
    this.pipelines = new PipelineSet(device, 'particles', pipelineLayout, module, { topology: 'triangle-strip' });

    this.dots = new GrowableBuffer(device, 'particle dots', DOT_BYTES * 4096);
    const C = GPUShaderStage.COMPUTE;
    this.computeLayout = device.createBindGroupLayout({
      label: 'dot pre-pass group 1',
      entries: [
        { binding: 0, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: C, buffer: { type: 'storage' } },
        { binding: 3, visibility: C, buffer: { type: 'uniform' } },
        { binding: 4, visibility: C, buffer: { type: 'read-only-storage' } },
      ],
    });
    const ub = () => device.createBuffer({ label: 'dot range', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.ranges = { plain: ub(), full: ub() };
    this.renderLayout = device.createBindGroupLayout({
      label: 'dot draw group 1',
      entries: [{ binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }],
    });
    const cLayout = device.createPipelineLayout({ bindGroupLayouts: [gpu.frameLayout, this.computeLayout] });
    const cDesc = (variant: 'plain' | 'full'): GPUComputePipelineDescriptor => ({
      label: `particle dots (${variant})`,
      layout: cLayout,
      compute: { module: device.createShaderModule({ label: `particle dots (${variant})`, code: dotComputeShader(gpu.commonWgsl, gpu.modifierWgsl.code, gpu.modifierWgsl.apply, variant) }), entryPoint: 'cs' },
    });
    // 'full' carries every modifier and compiles slowly: in the background; until it is ready the
    // dots that need it keep their 'plain' result (no forces / modifiers for those first seconds)
    this.dotCompute = { plain: device.createComputePipeline(cDesc('plain')), full: new BackgroundComputePipeline(device, cDesc('full'), () => gpu.shadersReady?.()) };
    const rModule = device.createShaderModule({ label: 'particle dots (draw)', code: dotRenderShader(gpu.commonWgsl) });
    this.dotPipelines = new PipelineSet(device, 'particle dots', device.createPipelineLayout({ bindGroupLayouts: [gpu.frameLayout, this.renderLayout] }), rModule, { topology: 'triangle-strip' });
  }

  prepare(items: StyleItem[], frame?: FrameInfo): void {
    const n = Math.max(1, items.length);
    const recF = new Float32Array(n * STROKE_REC_WORDS);
    const recU = new Uint32Array(recF.buffer);
    const styleIndex = new Map<LookStyle, number>();
    const styles: LookStyle[] = [];
    const counts: number[] = [];
    let first = 0;
    let fill = 0;
    let fullStart = 0, fullEnd = 0;
    const vp = frame?.vp;
    const tmp = vec4.create();
    const cornerLists: Corner[][] = [];
    let cornerTotal = 0;
    items.forEach((item, idx) => {
      let pi = styleIndex.get(item.style);
      if (pi === undefined) {
        pi = styles.length;
        styleIndex.set(item.style, pi);
        styles.push(item.style);
      }
      const plan = planDots(item, item.style, frame?.densityScale ?? 1);
      // round / tapered ends: cap dots after the body dots (particleEnds.ts)
      const [c0, c1] = planCaps(item, item.style, plan.spacing, plan.count);
      plan.count += c0 + c1;
      writeStrokeRec(recF, recU, idx, item, pi, plan.spacing, first, plan.count);
      recU[idx * STROKE_REC_WORDS + 26] = c0 | (c1 << 16);
      // Tube depth follows the width: reference width (half float) in flags bits 16-31 (particlePlan.ts)
      if (plan.count && Number(readParam<number>(item.style, OWNER, 'thickness')) > 0 && readParam<string>(item.style, OWNER, 'depthShape') !== 'sheet') {
        recU[idx * STROKE_REC_WORDS + 25] = flagsWithRefWidth(item.flags ?? 0, referenceWidth(item));
      }
      const cl = plan.count ? cornersForItem(item) : [];
      if (cl.length && cornerTotal < 1 << 23) {
        recU[idx * STROKE_REC_WORDS + 27] = (cornerTotal << 8) | Math.min(MAX_CORNERS_PER_STROKE, cl.length);
        cornerLists.push(cl);
        cornerTotal += cl.length;
      }
      if ((item.paramSlot ?? 0) !== 0 && plan.count) {
        // instance range the 'full' pre-pass (modifier hooks) has to cover
        if (fullEnd === 0) fullStart = first;
        fullEnd = first + plan.count;
      }
      counts.push(plan.count);
      first += plan.count;
      if (vp && plan.count) {
        // fill cost: dots x on-screen dot area at the stroke origin's depth
        const m = item.model as Float32Array;
        vec4.transformMat4(tmp, vec4.fromValues(m[12], m[13], m[14], 1), vp.view);
        const depth = Math.max(1e-3, -tmp[2]);
        const isOrtho = vp.camera.projection === 'orthographic';
        fill += estimateFill(plan.count, item.style, isOrtho ? vp.pxScale : vp.pxScale / depth);
      }
    });
    this.total = first;
    this.fill = fill;
    this.fullRange = [fullStart, fullEnd];
    this.gpu.device.queue.writeBuffer(this.ranges.plain, 0, new Uint32Array([0, first, 0, 0]));
    this.gpu.device.queue.writeBuffer(this.ranges.full, 0, new Uint32Array([fullStart, fullEnd, 0, 0]));
    this.runs = new Map();
    for (const [g, r] of runsByGroup(items, counts)) this.runs.set(g, { ...r, blend: readParam<string>(items[r.item].style, OWNER, 'blend') ?? 'normal' });

    const parF = new Float32Array(Math.max(1, styles.length) * PLOOK_WORDS);
    const parU = new Uint32Array(parF.buffer);
    styles.forEach((s, i) =>
      packParticleLook(
        parF, parU, i, s,
        this.gpu.lutIndex(readParam<string>(s, OWNER, 'profileA')),
        this.gpu.lutIndex(readParam<string>(s, OWNER, 'profileB')),
        this.gpu.spriteLayer(readParam<string>(s, OWNER, 'sprite')),
        this.gpu.lutValueIndex(readParam<string>(s, OWNER, 'sizeAcross')),
      ),
    );
    const cornerF = new Float32Array(Math.max(1, cornerTotal) * CORNER_FLOATS);
    let at = 0;
    for (const cl of cornerLists) {
      packCorners(cl, cornerF, at);
      at += cl.length;
    }
    const grewA = this.records.ensure(recF.byteLength);
    const grewP = this.params.ensure(parF.byteLength);
    const grewK = this.corners.ensure(cornerF.byteLength);
    const grewB = grewP || grewK;
    // the dot buffer must fit one storage binding (it grows by doubling): else evaluate in the vertex stage
    const lim = Math.min(this.gpu.device.limits.maxStorageBufferBindingSize, this.gpu.device.limits.maxBufferSize);
    this.mode = particlePath.mode === 'compute' && 2 * first * DOT_BYTES <= lim ? 'compute' : 'vertex';
    const grewC = this.mode === 'compute' && this.dots.ensure(Math.max(1, first) * DOT_BYTES);
    if (grewA || grewB || grewC || !this.computeBind) {
      const bind = (range: GPUBuffer) =>
        this.gpu.device.createBindGroup({
          layout: this.computeLayout,
          entries: [
            { binding: 0, resource: { buffer: this.records.buffer } },
            { binding: 1, resource: { buffer: this.params.buffer } },
            { binding: 2, resource: { buffer: this.dots.buffer } },
            { binding: 3, resource: { buffer: range } },
            { binding: 4, resource: { buffer: this.corners.buffer } },
          ],
        });
      this.computeBind = bind(this.ranges.plain);
      this.computeBindFull = bind(this.ranges.full);
      this.renderBind = this.gpu.device.createBindGroup({ layout: this.renderLayout, entries: [{ binding: 2, resource: { buffer: this.dots.buffer } }] });
    }
    if (grewA || grewB || !this.bindGroup) {
      this.bindGroup = this.gpu.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.records.buffer } },
          { binding: 1, resource: { buffer: this.params.buffer } },
          { binding: 2, resource: { buffer: this.corners.buffer } },
        ],
      });
    }
    this.gpu.device.queue.writeBuffer(this.corners.buffer, 0, cornerF);
    uploadRecords(this.gpu.device, this.records.buffer, recF, items.length);
    this.gpu.device.queue.writeBuffer(this.params.buffer, 0, parF);
  }

  /** Dot pre-pass: evaluate every dot of this prepare once (after the frame uniform is written). */
  compute(encoder: GPUCommandEncoder, frameBindGroup: GPUBindGroup): void {
    if (this.mode !== 'compute' || this.total === 0 || !this.computeBind || !this.computeBindFull) return;
    const max = this.gpu.device.limits.maxComputeWorkgroupsPerDimension;
    const pass = encoder.beginComputePass({ label: 'particle dots' });
    pass.setBindGroup(0, frameBindGroup);
    const run = (pipe: GPUComputePipeline, bind: GPUBindGroup, count: number) => {
      const groups = Math.ceil(count / DOT_WORKGROUP);
      const x = Math.min(groups, max);
      pass.setPipeline(pipe);
      pass.setBindGroup(1, bind);
      pass.dispatchWorkgroups(x, Math.ceil(groups / x));
    };
    run(this.dotCompute.plain, this.computeBind, this.total);
    const [a, b] = this.fullRange;
    const full = this.dotCompute.full.pipeline;
    if (b > a && full) run(full, this.computeBindFull, b - a);
    pass.end();
  }

  encodeGroup(pass: GPURenderPassEncoder, frameBindGroup: GPUBindGroup, group: number, format: GPUTextureFormat): void {
    const run = this.runs.get(group);
    if (!run || run.count === 0) return;
    if (this.mode === 'compute') {
      if (!this.renderBind) return;
      pass.setPipeline(this.dotPipelines.get(format, run.blend));
      pass.setBindGroup(0, frameBindGroup);
      pass.setBindGroup(1, this.renderBind);
      pass.draw(4, run.count, 0, run.first);
      return;
    }
    if (!this.bindGroup) return;
    // vertex path (dot buffer too large): this shader also carries every modifier, so it compiles in the background
    const pipe = this.pipelines.getWhenReady(format, run.blend, () => this.gpu.shadersReady?.());
    if (!pipe) return;
    pass.setPipeline(pipe);
    pass.setBindGroup(0, frameBindGroup);
    pass.setBindGroup(1, this.bindGroup);
    pass.draw(4, run.count, 0, run.first);
  }

  instanceCount() {
    return this.total;
  }

  fillEstimate() {
    return this.fill;
  }

  destroy() {
    this.dots.destroy();
    this.ranges.plain.destroy();
    this.ranges.full.destroy();
    this.records.destroy();
    this.params.destroy();
    this.corners.destroy();
  }
}

registerRenderStyle({
  id: 'particles',
  label: 'Particle line',
  order: 20,
  kind: 'dots',
  createRenderer: (gpu) => new ParticleRenderer(gpu),
});
