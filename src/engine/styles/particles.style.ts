/**
 * Particle line style: instanced dots whose positions are computed in the vertex stage from
 * (stroke record, dot index, seed). One instanced draw per run of same-blend strokes per layer.
 */
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import { BLEND_MODES, GrowableBuffer, STROKE_REC_WORDS, blendState, uploadRecords, writeStrokeRec } from '../gpu/records';
import { PLOOK_WORDS, packParticleLook, planDots } from './particlePlan';
import { particleShader } from './particleShader';
import { registerRenderStyle, type GpuShared, type StyleItem, type StyleRenderer } from './registry';

const OWNER = 'style:particles';

interface Run {
  layerIndex: number;
  blend: string;
  first: number;
  count: number;
}

class ParticleRenderer implements StyleRenderer {
  private pipelines = new Map<string, GPURenderPipeline>();
  private records: GrowableBuffer;
  private params: GrowableBuffer;
  private bindGroup: GPUBindGroup | null = null;
  private layout: GPUBindGroupLayout;
  private runs: Run[] = [];
  private total = 0;

  constructor(private gpu: GpuShared) {
    const { device } = gpu;
    this.records = new GrowableBuffer(device, 'particle records', 96 * 256);
    this.params = new GrowableBuffer(device, 'particle looks', 96 * 32);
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
    for (const mode of BLEND_MODES) {
      this.pipelines.set(
        mode,
        device.createRenderPipeline({
          label: `particles ${mode}`,
          layout: pipelineLayout,
          vertex: { module, entryPoint: 'vs' },
          fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.format, blend: blendState(mode) }] },
          primitive: { topology: 'triangle-list' },
        }),
      );
    }
  }

  prepare(items: StyleItem[]): void {
    const n = Math.max(1, items.length);
    const recF = new Float32Array(n * STROKE_REC_WORDS);
    const recU = new Uint32Array(recF.buffer);
    const styleIndex = new Map<LookStyle, number>();
    const styles: LookStyle[] = [];
    this.runs = [];
    let first = 0;
    items.forEach((item, idx) => {
      let pi = styleIndex.get(item.style);
      if (pi === undefined) {
        pi = styles.length;
        styleIndex.set(item.style, pi);
        styles.push(item.style);
      }
      const plan = planDots(item, item.style);
      writeStrokeRec(recF, recU, idx, item, pi, plan.spacing, first, plan.count);
      const blend = readParam<string>(item.style, OWNER, 'blend') ?? 'normal';
      const last = this.runs[this.runs.length - 1];
      if (last && last.layerIndex === item.layerIndex && last.blend === blend) last.count += plan.count;
      else this.runs.push({ layerIndex: item.layerIndex, blend, first, count: plan.count });
      first += plan.count;
    });
    this.total = first;

    const parF = new Float32Array(Math.max(1, styles.length) * PLOOK_WORDS);
    const parU = new Uint32Array(parF.buffer);
    styles.forEach((s, i) =>
      packParticleLook(
        parF, parU, i, s,
        this.gpu.lutIndex(readParam<string>(s, OWNER, 'profileA')),
        this.gpu.lutIndex(readParam<string>(s, OWNER, 'profileB')),
        this.gpu.spriteLayer(readParam<string>(s, OWNER, 'sprite')),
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

  encode(pass: GPURenderPassEncoder, frameBindGroup: GPUBindGroup, layerIndex: number): void {
    if (!this.bindGroup) return;
    for (const run of this.runs) {
      if (run.layerIndex !== layerIndex || run.count === 0) continue;
      pass.setPipeline(this.pipelines.get(run.blend) ?? this.pipelines.get('normal')!);
      pass.setBindGroup(0, frameBindGroup);
      pass.setBindGroup(1, this.bindGroup);
      pass.draw(6, run.count, 0, run.first);
    }
  }

  instanceCount() {
    return this.total;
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
  createRenderer: (gpu) => new ParticleRenderer(gpu),
});
