/**
 * Particle line style: instanced dots whose positions are computed in the vertex stage from
 * (stroke record, dot index, seed). One instanced draw per draw group (passes/drawList.ts).
 */
import { vec4 } from 'gl-matrix';
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import { GrowableBuffer, PipelineSet, STROKE_REC_WORDS, uploadRecords, writeStrokeRec } from '../gpu/records';
import { runsByGroup } from '../passes/drawList';
import { PLOOK_WORDS, estimateFill, packParticleLook, planDots } from './particlePlan';
import { particleShader } from './particleShader';
import { registerRenderStyle, type FrameInfo, type GpuShared, type StyleItem, type StyleRenderer } from './registry';

const OWNER = 'style:particles';

class ParticleRenderer implements StyleRenderer {
  private pipelines: PipelineSet;
  private records: GrowableBuffer;
  private params: GrowableBuffer;
  private bindGroup: GPUBindGroup | null = null;
  private layout: GPUBindGroupLayout;
  private runs = new Map<number, { first: number; count: number; blend: string }>();
  private total = 0;
  private fill = 0;

  constructor(private gpu: GpuShared) {
    const { device } = gpu;
    this.records = new GrowableBuffer(device, 'particle records', 112 * 256);
    this.params = new GrowableBuffer(device, 'particle looks', PLOOK_WORDS * 4 * 32);
    this.layout = device.createBindGroupLayout({
      label: 'particle group 1',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    const module = device.createShaderModule({
      label: 'particles',
      code: particleShader(gpu.commonWgsl, gpu.modifierWgsl.code, gpu.modifierWgsl.apply),
    });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [gpu.frameLayout, this.layout] });
    this.pipelines = new PipelineSet(device, 'particles', pipelineLayout, module, { topology: 'triangle-strip' });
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
    const vp = frame?.vp;
    const tmp = vec4.create();
    items.forEach((item, idx) => {
      let pi = styleIndex.get(item.style);
      if (pi === undefined) {
        pi = styles.length;
        styleIndex.set(item.style, pi);
        styles.push(item.style);
      }
      const plan = planDots(item, item.style);
      writeStrokeRec(recF, recU, idx, item, pi, plan.spacing, first, plan.count);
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
    const grewA = this.records.ensure(recF.byteLength);
    const grewB = this.params.ensure(parF.byteLength);
    if (grewA || grewB || !this.bindGroup) {
      this.bindGroup = this.gpu.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.records.buffer } },
          { binding: 1, resource: { buffer: this.params.buffer } },
        ],
      });
    }
    uploadRecords(this.gpu.device, this.records.buffer, recF, items.length);
    this.gpu.device.queue.writeBuffer(this.params.buffer, 0, parF);
  }

  encodeGroup(pass: GPURenderPassEncoder, frameBindGroup: GPUBindGroup, group: number, format: GPUTextureFormat): void {
    const run = this.runs.get(group);
    if (!this.bindGroup || !run || run.count === 0) return;
    pass.setPipeline(this.pipelines.get(format, run.blend));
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
    this.records.destroy();
    this.params.destroy();
  }
}

registerRenderStyle({
  id: 'particles',
  label: 'Particle line',
  order: 20,
  kind: 'dots',
  createRenderer: (gpu) => new ParticleRenderer(gpu),
});
