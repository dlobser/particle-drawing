/**
 * Fill style (props: core/properties/fillStyle.props.ts, owner 'style:fill'). Draws the area of a fill
 * (core/fill.ts): its bake is a triangle list (engine/fill/bakeFill.ts, 3 samples per triangle, plane
 * coordinates in the tangent slot), so every mode reads the shared sample buffer.
 *   solid     one instance per triangle, the fill colour (or the style colour) x opacity
 *   texture   the same triangles sampling an image asset from the ribbon texture array, tiled in the
 *             fill's plane coordinates (tile size, rotation, offset), optionally tinted
 *   particles one camera-independent quad per dot, flat in the fill's plane, at positions scattered on
 *             the CPU (engine/fill/scatter.ts, cached per bake version) with the shared dot sprites
 * Instances of all items share one range (records sorted by `first`); a draw group is drawn as runs of
 * consecutive items of the same kind, so stacking order is kept. StrokeRec.pad2 = first dot in the dot
 * buffer. Only fills reach this style (the engine filters; a Look without fill styles draws a default
 * solid fill).
 */
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import { fillTriangleSamples } from '../fill/bakeFill';
import { scatterFill } from '../fill/scatter';
import { GrowableBuffer, PipelineSet, STROKE_REC_WORDS, uploadRecords, writeStrokeRec } from '../gpu/records';
import { registerRenderStyle, type GpuShared, type StyleItem, type StyleRenderer } from './registry';

const OWNER = 'style:fill';
/** FParams: 7 x vec4. */
const PARAM_WORDS = 28;

const MODE: Record<string, number> = { solid: 0, texture: 1, particles: 2 };

function fillShader(common: string) {
  return /* wgsl */ `
${common}
struct FParams {
  mode: f32, opacity: f32, colorMode: f32, tint: f32,
  color: vec4f,
  texLayer: f32, texAspect: f32, texScale: f32, texRot: f32,
  texOff: vec2f, dotSize: f32, sizeJitter: f32,
  spriteLayer: f32, randomRot: f32, boil: f32, spacing: f32,
  opacityJitter: f32, pad0: f32, pad1: f32, pad2: f32,
  pad3: vec4f,
};
@group(1) @binding(1) var<storage, read> fparams: array<FParams>;
@group(1) @binding(2) var<storage, read> dots: array<vec4f>;
@group(1) @binding(3) var fillTex: texture_2d_array<f32>;
@group(1) @binding(4) var fillSmp: sampler;

fn baseColor(P: FParams, s: Sample) -> vec4f {
  return select(s.color, P.color, P.colorMode > 0.5);
}

struct TOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec4f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) param: u32,
  /** 1 inside; the anti-aliasing fringe fades to 0 one pixel outside the outline. */
  @location(3) fade: f32,
};

@vertex
fn vsTri(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> TOut {
  let k = findRecord(ii);
  let rec = strokes[k];
  let j = ii - rec.first;
  var o: TOut;
  o.fade = 1.0;
  if (j >= rec.pad3) { o.pos = vec4f(0.0, 0.0, -2.0, 1.0); o.color = vec4f(0.0); o.uv = vec2f(0.0); o.param = 0u; return o; }
  let s = loadSample(rec, j * 3u + vi);
  let P = fparams[rec.param];
  o.pos = F.proj * (F.view * (rec.model * vec4f(s.pos, 1.0)));
  o.color = baseColor(P, s);
  o.uv = s.tangent.xy;
  o.param = rec.param;
  return o;
}

/** Anti-aliasing fringe: one quad per outline segment (samples after the triangles), 1 px wide outwards. */
@vertex
fn vsEdge(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> TOut {
  let k = findRecord(ii);
  let rec = strokes[k];
  var o: TOut;
  o.pos = vec4f(0.0, 0.0, -2.0, 1.0); o.color = vec4f(0.0); o.uv = vec2f(0.0); o.param = 0u; o.fade = 0.0;
  let j = ii - rec.first;
  if (j < rec.pad3 || j >= rec.count) { return o; }
  let e = j - rec.pad3;
  let tri = rec.pad3 * 3u;
  let a = loadSample(rec, tri + e * 2u);
  let b = loadSample(rec, tri + e * 2u + 1u);
  let P = fparams[rec.param];
  let c = quadCorner(vi);
  let t = c.x * 0.5 + 0.5;
  let across = c.y * 0.5 + 0.5;
  let p0 = mix(a.pos, b.pos, t);
  let w = max((F.proj * (F.view * (rec.model * vec4f(p0, 1.0)))).w, 1e-4);
  let width = w / max(F.pxScale, 1e-6);
  let p = p0 + a.side * (width * across);
  o.pos = F.proj * (F.view * (rec.model * vec4f(p, 1.0)));
  o.color = baseColor(P, a);
  o.uv = mix(a.tangent.xy, b.tangent.xy, t);
  o.param = rec.param;
  o.fade = 1.0 - across;
  return o;
}

@fragment
fn fsTri(in: TOut) -> @location(0) vec4f {
  let P = fparams[in.param];
  // texture coordinates in tiles (derivatives taken before any branch)
  let c = cos(P.texRot);
  let sn = sin(P.texRot);
  let q = in.uv - P.texOff;
  let r = vec2f(c * q.x + sn * q.y, -sn * q.x + c * q.y);
  let tile = vec2f(max(P.texScale, 1e-3), max(P.texScale, 1e-3) / max(P.texAspect, 1e-3));
  let t = r / tile;
  let gx = dpdx(t);
  let gy = dpdy(t);
  let tuv = vec2f(fract(t.x), 1.0 - fract(t.y));
  let tex = textureSampleGrad(fillTex, fillSmp, tuv, i32(P.texLayer), vec2f(gx.x, -gx.y), vec2f(gy.x, -gy.y));
  var col = in.color;
  if (P.mode > 0.5) {
    col = select(vec4f(tex.rgb, tex.a * in.color.a), tex * in.color, P.tint > 0.5);
  }
  let a = col.a * P.opacity * F.alphaScale * clamp(in.fade, 0.0, 1.0);
  return vec4f(col.rgb * a, a);
}

struct DOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec4f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) layer: i32,
};

@vertex
fn vsDot(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> DOut {
  let k = findRecord(ii);
  let rec = strokes[k];
  let j = ii - rec.first;
  var o: DOut;
  o.pos = vec4f(0.0, 0.0, -2.0, 1.0);
  o.color = vec4f(0.0);
  o.uv = vec2f(0.0);
  o.layer = 0;
  if (j >= rec.count) { return o; }
  let P = fparams[rec.param];
  let d = dots[rec.pad2 + j];
  // interactive level of detail: a stable subset (random key below the kept fraction)
  if (d.w >= rec.spacing) { return o; }
  let s0 = loadSample(rec, 0u);
  let U = normalize(s0.side + vec3f(1e-7, 0.0, 0.0));
  let V = normalize(cross(s0.normal, U) + vec3f(0.0, 1e-7, 0.0));
  let r = rand4(rec.seed ^ 0x9e3779b9u, j);
  var centre = d.xyz;
  if (P.boil > 0.0) {
    let b = rand4(hash2(rec.seed, u32(max(F.frame, 0.0)) + 7u), j);
    centre += (U * (b.x - 0.5) + V * (b.y - 0.5)) * P.boil * P.spacing;
  }
  var half = 0.5 * P.dotSize * max(0.0, 1.0 + P.sizeJitter * (r.x * 2.0 - 1.0)) * F.dotScale;
  var alpha = baseColor(P, s0).a * P.opacity * (1.0 - P.opacityJitter * r.z) * F.alphaScale * F.dotAlpha;
  let cv = F.view * (rec.model * vec4f(centre, 1.0));
  let w = max((F.proj * cv).w, 1e-4);
  let px = 2.0 * half * F.pxScale / w;
  if (px < 1.0 && px > 0.0) { alpha *= px; half = half / px; }
  let ang = select(0.0, r.y * 6.2831853, P.randomRot > 0.5);
  let cr = quadCorner(vi);
  let ca = cos(ang);
  let sa = sin(ang);
  let rc = vec2f(ca * cr.x - sa * cr.y, sa * cr.x + ca * cr.y);
  let p = centre + (U * rc.x + V * rc.y) * half;
  o.pos = F.proj * (F.view * (rec.model * vec4f(p, 1.0)));
  let rgb = baseColor(P, s0).rgb;
  o.color = vec4f(rgb * alpha, alpha);
  o.uv = cr * 0.5 + 0.5;
  o.layer = i32(P.spriteLayer);
  return o;
}

@fragment
fn fsDot(in: DOut) -> @location(0) vec4f {
  let m = textureSample(sprites, spriteSampler, in.uv, in.layer);
  return vec4f(in.color.rgb * m.rgb, in.color.a) * m.a;
}
`;
}

type Kind = 'tri' | 'edge' | 'dot';
interface Run { kind: Kind; first: number; count: number; blend: string }
interface DotCache { id: string; key: string; dots: Float32Array; count: number; spacing: number }

class FillRenderer implements StyleRenderer {
  private tri: PipelineSet;
  private edge: PipelineSet;
  private dot: PipelineSet;
  private records: GrowableBuffer;
  private params: GrowableBuffer;
  private dotBuf: GrowableBuffer;
  private layout: GPUBindGroupLayout;
  private bindGroup: GPUBindGroup | null = null;
  private texView: GPUTextureView | null = null;
  private runs = new Map<number, Run[]>();
  private total = 0;
  private dotCache = new Map<string, DotCache>();

  constructor(private gpu: GpuShared) {
    const { device } = gpu;
    this.records = new GrowableBuffer(device, 'fill records', 128 * 64);
    this.params = new GrowableBuffer(device, 'fill params', PARAM_WORDS * 4 * 16);
    this.dotBuf = new GrowableBuffer(device, 'fill dots', 16 * 1024);
    const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    this.layout = device.createBindGroupLayout({
      label: 'fill group 1',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: VF, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    });
    const module = device.createShaderModule({ label: 'fill', code: fillShader(gpu.commonWgsl) });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [gpu.frameLayout, this.layout] });
    this.tri = new PipelineSet(device, 'fill', layout, module, { vs: 'vsTri', fs: 'fsTri' });
    this.dot = new PipelineSet(device, 'fill dots', layout, module, { vs: 'vsDot', fs: 'fsDot' });
    this.edge = new PipelineSet(device, 'fill edges', layout, module, { vs: 'vsEdge', fs: 'fsTri' });
  }

  private scatter(item: StyleItem): DotCache {
    const s = item.style;
    const density = readParam<number>(s, OWNER, 'density');
    const jitter = readParam<number>(s, OWNER, 'jitter');
    const seed = (Number(readParam(s, OWNER, 'seed') ?? 0) + (item.seed >>> 0)) >>> 0;
    const maxDots = readParam<number>(s, OWNER, 'maxDots');
    const id = `${item.strokeId}|${density}|${jitter}|${seed}|${maxDots}`;
    const key = `${item.bakeVersion}|${item.sampleCount}|${item.sampleOffset}|${item.length}`;
    const hit = this.dotCache.get(id);
    if (hit && hit.key === key && item.bakeVersion !== undefined && item.bakeVersion >= 0) return hit;
    const data = item.bakedData ?? new Float32Array(0);
    const sc = scatterFill(data, item.sampleCount, item.length, { density, jitter, seed, maxDots });
    const c: DotCache = { id, key, dots: sc.dots, count: sc.count, spacing: sc.spacing };
    this.dotCache.set(id, c);
    return c;
  }

  prepare(items: StyleItem[]): void {
    const n = Math.max(1, items.length);
    const recF = new Float32Array(n * STROKE_REC_WORDS);
    const recU = new Uint32Array(recF.buffer);
    const styleIndex = new Map<LookStyle, number>();
    const styles: LookStyle[] = [];
    const dotParts: { dots: Float32Array; at: number }[] = [];
    let dotTotal = 0;
    let first = 0;
    const live = new Set<string>();
    this.runs = new Map();
    items.forEach((item, idx) => {
      let pi = styleIndex.get(item.style);
      if (pi === undefined) {
        pi = styles.length;
        styleIndex.set(item.style, pi);
        styles.push(item.style);
      }
      const mode = readParam<string>(item.style, OWNER, 'mode');
      const kind: Kind = mode === 'particles' ? 'dot' : 'tri';
      let count = 0;
      let lodKeep = 1;
      let dotAt = 0;
      let tris = 0;
      if (kind === 'tri') {
        const triSamples = item.bakedData ? fillTriangleSamples(item.bakedData, item.sampleCount) : item.sampleCount - (item.sampleCount % 3);
        tris = triSamples / 3;
        count = tris + Math.max(0, Math.floor((item.sampleCount - triSamples) / 2));
      } else {
        const sc = this.scatter(item);
        live.add(sc.id);
        count = sc.count;
        dotAt = dotTotal;
        dotParts.push({ dots: sc.dots, at: dotTotal });
        dotTotal += sc.count;
        lodKeep = Math.min(1, Math.max(0, item.lodScale ?? 1));
        styleSpacing.set(item.style, sc.spacing);
      }
      // StrokeRec: spacing slot = kept dot fraction (level of detail), pad2 = first dot
      writeStrokeRec(recF, recU, idx, item, pi, kind === 'dot' ? (lodKeep >= 1 ? 2 : lodKeep) : 0, first, count);
      recU[idx * STROKE_REC_WORDS + 26] = dotAt;
      recU[idx * STROKE_REC_WORDS + 27] = tris;
      const g = item.group ?? -1;
      const blend = readParam<string>(item.style, OWNER, 'blend') ?? 'normal';
      const list = this.runs.get(g) ?? [];
      const push = (k: Kind, at: number, n: number) => {
        if (!n) return;
        const last = list[list.length - 1];
        if (last && last.kind === k && last.blend === blend && last.first + last.count === at) last.count += n;
        else list.push({ kind: k, first: at, count: n, blend });
      };
      if (kind === 'tri') {
        // the fill, then its fringe (a following fill draws over both)
        push('tri', first, tris);
        push('edge', first + tris, count - tris);
      } else push('dot', first, count);
      this.runs.set(g, list);
      first += count;
    });
    for (const k of this.dotCache.keys()) if (!live.has(k)) this.dotCache.delete(k);
    this.total = first;

    const par = new Float32Array(Math.max(1, styles.length) * PARAM_WORDS);
    styles.forEach((s, i) => {
      const o = i * PARAM_WORDS;
      const e = <T,>(p: string) => readParam<T>(s, OWNER, p);
      par[o] = MODE[e<string>('mode')] ?? 0;
      par[o + 1] = e<number>('opacity');
      par[o + 2] = e<string>('colorMode') === 'style' ? 1 : 0;
      par[o + 3] = e<boolean>('textureTint') ? 1 : 0;
      const col = (e<number[]>('color') ?? [1, 1, 1, 1]) as number[];
      par.set([col[0] ?? 1, col[1] ?? 1, col[2] ?? 1, col[3] ?? 1], o + 4);
      const tex = this.gpu.ribbonTexture(e<string>('texture') || undefined);
      par[o + 8] = tex.layer;
      par[o + 9] = tex.aspect || 1;
      par[o + 10] = e<number>('textureScale');
      par[o + 11] = (e<number>('textureRotation') * Math.PI) / 180;
      par[o + 12] = e<number>('textureOffsetX');
      par[o + 13] = e<number>('textureOffsetY');
      par[o + 14] = e<number>('dotSize');
      par[o + 15] = e<number>('sizeJitter');
      par[o + 16] = this.gpu.spriteLayer(e<string>('sprite') || 'soft');
      par[o + 17] = e<boolean>('randomRotation') ? 1 : 0;
      par[o + 18] = e<number>('boil');
      par[o + 19] = styleSpacing.get(s) ?? 1;
      par[o + 20] = e<number>('opacityJitter');
    });
    styleSpacing.clear();

    const dots = new Float32Array(Math.max(4, dotTotal * 4));
    for (const p of dotParts) dots.set(p.dots, p.at * 4);

    const grew = [this.records.ensure(recF.byteLength), this.params.ensure(par.byteLength), this.dotBuf.ensure(dots.byteLength)].some(Boolean);
    const tex = this.gpu.ribbonTextures();
    if (grew || !this.bindGroup || tex.view !== this.texView) {
      this.texView = tex.view;
      this.bindGroup = this.gpu.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.records.buffer } },
          { binding: 1, resource: { buffer: this.params.buffer } },
          { binding: 2, resource: { buffer: this.dotBuf.buffer } },
          { binding: 3, resource: tex.view },
          { binding: 4, resource: tex.linear },
        ],
      });
    }
    uploadRecords(this.gpu.device, this.records.buffer, recF, items.length);
    this.gpu.device.queue.writeBuffer(this.params.buffer, 0, par);
    if (dotTotal) this.gpu.device.queue.writeBuffer(this.dotBuf.buffer, 0, dots, 0, dotTotal * 4);
  }

  encodeGroup(pass: GPURenderPassEncoder, frameBindGroup: GPUBindGroup, group: number, format: GPUTextureFormat): void {
    const runs = this.runs.get(group);
    if (!this.bindGroup || !runs) return;
    for (const run of runs) {
      if (!run.count) continue;
      pass.setPipeline((run.kind === 'dot' ? this.dot : run.kind === 'edge' ? this.edge : this.tri).get(format, run.blend));
      pass.setBindGroup(0, frameBindGroup);
      pass.setBindGroup(1, this.bindGroup);
      pass.draw(run.kind === 'tri' ? 3 : 6, run.count, 0, run.first);
    }
  }

  instanceCount() {
    return this.total;
  }

  destroy() {
    this.records.destroy();
    this.params.destroy();
    this.dotBuf.destroy();
  }
}

/** Lattice spacing of the dots scattered for a style this prepare (boil distance). */
const styleSpacing = new Map<LookStyle, number>();

registerRenderStyle({ id: 'fill', label: 'Fill (fills only)', order: 40, kind: 'segments', createRenderer: (gpu) => new FillRenderer(gpu) });
