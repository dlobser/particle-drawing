/**
 * Plain line / ribbon-lite style: one camera-independent quad per baked segment, flat on the
 * surface, width from the width channel. The fast fallback and roughing look.
 */
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import { GrowableBuffer, PipelineSet, STROKE_REC_WORDS, uploadRecords, writeStrokeRec } from '../gpu/records';
import { runsByGroup } from '../passes/drawList';
import { registerRenderStyle, type GpuShared, type StyleItem, type StyleRenderer } from './registry';

const OWNER = 'style:line';
const PARAM_WORDS = 4;

function lineShader(common: string) {
  return /* wgsl */ `
${common}
/** cap: 1 = round ends (two extra instances per stroke after its segments, each a half disc). */
struct LineParams { widthScale: f32, opacity: f32, cap: f32, pad1: f32 };
@group(1) @binding(1) var<storage, read> lparams: array<LineParams>;

struct VOut { @builtin(position) pos: vec4f, @location(0) color: vec4f, @location(1) u: f32, @location(2) @interpolate(flat) pslot: u32, @location(3) cap: vec2f };

/** Round end k (0 start, 1 end): a quad from the end point outwards, cut to a half disc in the fragment stage. */
fn capVertex(rec: StrokeRec, P: LineParams, k: u32, c: vec2f) -> VOut {
  var o: VOut;
  let a = loadSample(rec, select(0u, rec.sampleCount - 1u, k == 1u));
  let u = select(0.0, 1.0, k == 1u);
  let M = strokeMods(rec.pslot, u);
  if (M.alpha <= 0.0) { o.pos = vec4f(0.0, 0.0, -2.0, 1.0); o.color = vec4f(0.0); o.u = 0.0; o.pslot = 0u; o.cap = vec2f(-2.0, 0.0); return o; }
  var halfW = 0.5 * a.width * P.widthScale * M.width;
  var alpha = a.opacity * a.color.a * P.opacity * M.opacity * F.alphaScale;
  let centre = F.view * (rec.model * vec4f(a.pos, 1.0));
  let w = max((F.proj * centre).w, 1e-4);
  let px = 2.0 * halfW * F.pxScale / w;
  if (px < 1.0 && px > 0.0) { alpha *= px; halfW = halfW / px; }
  let along = c.x * 0.5 + 0.5;
  let outward = select(-1.0, 1.0, k == 1u);
  let p = a.pos + a.tangent * (outward * along * halfW * pdEven(rec.model, a.tangent)) + a.side * (c.y * halfW * pdEven(rec.model, a.side));
  o.pos = F.proj * (F.view * (rec.model * vec4f(p, 1.0)));
  o.color = vec4f(a.color.rgb * alpha, alpha);
  o.u = u;
  o.pslot = rec.pslot;
  o.cap = vec2f(along, c.y);
  return o;
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let k = findRecord(ii);
  let rec = strokes[k];
  let j = ii - rec.first;
  var o: VOut;
  o.cap = vec2f(-2.0, 0.0);
  if (j >= rec.count) { o.pos = vec4f(0.0, 0.0, -2.0, 1.0); o.color = vec4f(0.0); o.u = 0.0; o.pslot = 0u; return o; }
  let P = lparams[rec.param];
  let nSeg = rec.sampleCount - 1u;
  if (j >= nSeg) { return capVertex(rec, P, j - nSeg, quadCorner(vi)); }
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
  var alpha = mix(a.opacity, b.opacity, t) * mix(a.color.a, b.color.a, t) * P.opacity * select(1.0, M.opacity, M.alpha > 0.0) * F.alphaScale;
  let centre = F.view * (rec.model * vec4f(pos, 1.0));
  let w = max((F.proj * centre).w, 1e-4);
  let px = 2.0 * halfW * F.pxScale / w;
  if (px < 1.0 && px > 0.0) { alpha *= px; halfW = halfW / px; }
  let p = pos + side * (halfW * c.y * pdEven(rec.model, side));
  o.pos = F.proj * (F.view * (rec.model * vec4f(p, 1.0)));
  let rgb = mix(a.color.rgb, b.color.rgb, t);
  o.color = vec4f(rgb * alpha, alpha);
  o.u = u;
  o.pslot = rec.pslot;
  return o;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  if (in.cap.x > -1.0 && dot(in.cap, in.cap) > 1.0) { discard; }
  if (in.pslot == 0u) { return in.color; }
  let M = strokeMods(in.pslot, clamp(in.u, 0.0, 1.0));
  if (M.alpha <= 0.0) { discard; }
  return in.color * M.alpha;
}
`;
}

class LineRenderer implements StyleRenderer {
  private pipelines: PipelineSet;
  private records: GrowableBuffer;
  private params: GrowableBuffer;
  private layout: GPUBindGroupLayout;
  private bindGroup: GPUBindGroup | null = null;
  private runs = new Map<number, { first: number; count: number; blend: string }>();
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
    this.pipelines = new PipelineSet(device, 'line', layout, module);
  }

  prepare(items: StyleItem[]): void {
    const n = Math.max(1, items.length);
    const recF = new Float32Array(n * STROKE_REC_WORDS);
    const recU = new Uint32Array(recF.buffer);
    const styleIndex = new Map<LookStyle, number>();
    const styles: LookStyle[] = [];
    const counts: number[] = [];
    let first = 0;
    items.forEach((item, idx) => {
      let pi = styleIndex.get(item.style);
      if (pi === undefined) {
        pi = styles.length;
        styleIndex.set(item.style, pi);
        styles.push(item.style);
      }
      const segs = Math.max(0, item.sampleCount - 1);
      const count = segs > 0 && readParam<string>(item.style, OWNER, 'cap') !== 'flat' ? segs + 2 : segs;
      writeStrokeRec(recF, recU, idx, item, pi, 0, first, count);
      counts.push(count);
      first += count;
    });
    this.total = first;
    this.runs = new Map();
    for (const [g, r] of runsByGroup(items, counts)) this.runs.set(g, { ...r, blend: readParam<string>(items[r.item].style, OWNER, 'blend') ?? 'normal' });
    const par = new Float32Array(Math.max(1, styles.length) * PARAM_WORDS);
    styles.forEach((s, i) => {
      par[i * PARAM_WORDS] = readParam<number>(s, OWNER, 'widthScale');
      par[i * PARAM_WORDS + 1] = readParam<number>(s, OWNER, 'opacity');
      par[i * PARAM_WORDS + 2] = readParam<string>(s, OWNER, 'cap') === 'flat' ? 0 : 1;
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

  encodeGroup(pass: GPURenderPassEncoder, frameBindGroup: GPUBindGroup, group: number, format: GPUTextureFormat): void {
    const run = this.runs.get(group);
    if (!this.bindGroup || !run || run.count === 0) return;
    pass.setPipeline(this.pipelines.get(format, run.blend));
    pass.setBindGroup(0, frameBindGroup);
    pass.setBindGroup(1, this.bindGroup);
    pass.draw(6, run.count, 0, run.first);
  }

  instanceCount() {
    return this.total;
  }

  destroy() {
    this.records.destroy();
    this.params.destroy();
  }
}

registerRenderStyle({ id: 'line', label: 'Plain line', order: 10, kind: 'segments', createRenderer: (gpu) => new LineRenderer(gpu) });
