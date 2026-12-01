/**
 * Plain line / ribbon-lite style: one camera-independent quad per baked segment, flat on the
 * surface, width from the width channel. The fast fallback and roughing look.
 */
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import { BLEND_MODES, GrowableBuffer, STROKE_REC_WORDS, blendState, uploadRecords, writeStrokeRec } from '../gpu/records';
import { registerRenderStyle, type GpuShared, type StyleItem, type StyleRenderer } from './registry';

const OWNER = 'style:line';
const PARAM_WORDS = 4;

function lineShader(common: string) {
  return /* wgsl */ `
${common}
struct LineParams { widthScale: f32, opacity: f32, pad0: f32, pad1: f32 };
@group(1) @binding(1) var<storage, read> lparams: array<LineParams>;

struct VOut { @builtin(position) pos: vec4f, @location(0) color: vec4f, @location(1) u: f32, @location(2) @interpolate(flat) pslot: u32 };

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let k = findRecord(ii);
  let rec = strokes[k];
  let j = ii - rec.first;
  var o: VOut;
  if (j >= rec.count) { o.pos = vec4f(0.0, 0.0, -2.0, 1.0); o.color = vec4f(0.0); o.u = 0.0; o.pslot = 0u; return o; }
  let P = lparams[rec.param];
  let a = loadSample(rec, j);
  let b = loadSample(rec, j + 1u);
  let c = quadCorner(vi);
  let t = c.x * 0.5 + 0.5;
  let pos = mix(a.pos, b.pos, t);
  // draw-on / dashes: width shape per vertex, visibility per fragment (exact ends)
  let u = mix(a.arc, b.arc, t) / max(rec.length, 1e-6);
  let M = strokeMods(rec.pslot, clamp(u, 0.0, 1.0));
  let side = normalize(mix(a.side, b.side, t) + vec3f(0.0, 1e-7, 0.0));
  var halfW = 0.5 * mix(a.width, b.width, t) * P.widthScale * select(1.0, M.width, M.alpha > 0.0);
  var alpha = mix(a.opacity, b.opacity, t) * mix(a.color.a, b.color.a, t) * P.opacity * select(1.0, M.opacity, M.alpha > 0.0);
  let centre = F.view * (rec.model * vec4f(pos, 1.0));
  let w = max((F.proj * centre).w, 1e-4);
  let px = 2.0 * halfW * F.pxScale / w;
  if (px < 1.0 && px > 0.0) { alpha *= px; halfW = halfW / px; }
  let p = pos + side * halfW * c.y;
  o.pos = F.proj * (F.view * (rec.model * vec4f(p, 1.0)));
  let rgb = mix(a.color.rgb, b.color.rgb, t);
  o.color = vec4f(rgb * alpha, alpha);
  o.u = u;
  o.pslot = rec.pslot;
  return o;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  if (in.pslot == 0u) { return in.color; }
  let M = strokeMods(in.pslot, clamp(in.u, 0.0, 1.0));
  if (M.alpha <= 0.0) { discard; }
  return in.color * M.alpha;
}
`;
}

interface Run {
  layerIndex: number;
  blend: string;
  first: number;
  count: number;
}

class LineRenderer implements StyleRenderer {
  private pipelines = new Map<string, GPURenderPipeline>();
  private records: GrowableBuffer;
  private params: GrowableBuffer;
  private layout: GPUBindGroupLayout;
  private bindGroup: GPUBindGroup | null = null;
  private runs: Run[] = [];
  private total = 0;

  constructor(private gpu: GpuShared) {
    const { device } = gpu;
    this.records = new GrowableBuffer(device, 'line records', 96 * 256);
    this.params = new GrowableBuffer(device, 'line params', 16 * 32);
    this.layout = device.createBindGroupLayout({
      label: 'line group 1',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    const module = device.createShaderModule({ label: 'line', code: lineShader(gpu.commonWgsl) });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [gpu.frameLayout, this.layout] });
    for (const mode of BLEND_MODES) {
      this.pipelines.set(
        mode,
        device.createRenderPipeline({
          label: `line ${mode}`,
          layout,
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
      const count = Math.max(0, item.sampleCount - 1);
      writeStrokeRec(recF, recU, idx, item, pi, 0, first, count);
      const blend = readParam<string>(item.style, OWNER, 'blend') ?? 'normal';
      const last = this.runs[this.runs.length - 1];
      if (last && last.layerIndex === item.layerIndex && last.blend === blend) last.count += count;
      else this.runs.push({ layerIndex: item.layerIndex, blend, first, count });
      first += count;
    });
    this.total = first;
    const par = new Float32Array(Math.max(1, styles.length) * PARAM_WORDS);
    styles.forEach((s, i) => {
      par[i * PARAM_WORDS] = readParam<number>(s, OWNER, 'widthScale');
      par[i * PARAM_WORDS + 1] = readParam<number>(s, OWNER, 'opacity');
    });
    const grewA = this.records.ensure(recF.byteLength);
    const grewB = this.params.ensure(par.byteLength);
    const grew = grewA || grewB;
    if (grew || !this.bindGroup) {
      this.bindGroup = this.gpu.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.records.buffer } },
          { binding: 1, resource: { buffer: this.params.buffer } },
        ],
      });
    }
    uploadRecords(this.gpu.device, this.records.buffer, recF, items.length);
    this.gpu.device.queue.writeBuffer(this.params.buffer, 0, par);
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

registerRenderStyle({ id: 'line', label: 'Plain line', order: 10, createRenderer: (gpu) => new LineRenderer(gpu) });
