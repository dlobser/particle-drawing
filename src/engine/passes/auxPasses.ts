/**
 * Auxiliary GPU passes: linear view depth and stroke id, rendered from the frame's baked strokes.
 *
 *   engine.renderFrame(t, { aux: { depth: viewA, id: viewB, depthRange?: [near, far] } })
 *
 * Both targets are rgba8unorm views the size of the frame's target (canvas or `target`). Encoding in
 * passes/depthPack.ts (depth: 16 bits over R (coarse) + G (fine), B = coverage; id: 24-bit hash in
 * RGB, A = coverage). The default depth range is the frame camera's near..far; pass `depthRange` for
 * a tighter, fixed range (better precision, and stable across a shot).
 *
 * Geometry: every baked stroke (the same candidates picking uses, so bakes and the image cache do not
 * hide anything) becomes capsule segments between consecutive samples, line width wide, drawn with a
 * depth buffer (nearest wins). Draw-on / dashes hide samples exactly like the CPU mirror of the shader
 * (reveal/math.ts, per sample). Particle scatter beyond the line width, sprite shapes and forces that
 * move single dots are not in these passes: they describe the line, not each dot.
 */
import type { PDDocument, Stroke } from '../../core/types';
import { SAMPLE_FLOATS, S_ARC, S_POS, S_WIDTH } from '../bake/layout';
import type { FrameSize, ViewProjection } from '../camera';
import type { EvaluatedScene } from '../evaluate';
import { strokeMods } from '../reveal/math';
import { STROKE_PARAM_FLOATS, hasStrokeParams, packStrokeParams } from '../reveal/params';
import { idCode } from './depthPack';

export interface AuxPassTargets {
  /** rgba8unorm view for packed linear depth. */
  depth?: GPUTextureView;
  /** rgba8unorm view for stroke id codes. */
  id?: GPUTextureView;
  /** Linear depth range used for the packing (default: the frame camera's near and far). */
  depthRange?: [number, number];
  /** Receives the range actually used (to decode). */
  onRange?: (near: number, far: number) => void;
}

export interface AuxCandidate {
  id: string;
  data: Float32Array;
  count: number;
  model: ArrayLike<number>;
}

/** Floats per segment instance: a.xyz, a.width, b.xyz, b.width, id bits, pad x3. */
export const AUX_SEG_FLOATS = 12;

/**
 * World-space capsule segments for the visible part of each candidate (reveal / dashes applied per
 * sample). Pure; used by the GPU pass and tests.
 */
export function buildAuxSegments(cands: AuxCandidate[], strokes: Map<string, Stroke>, seconds: number): Float32Array {
  let total = 0;
  for (const c of cands) total += Math.max(0, c.count - 1) + (c.count === 1 ? 1 : 0);
  const out = new Float32Array(Math.max(1, total) * AUX_SEG_FLOATS);
  const bits = new Uint32Array(out.buffer);
  const params = new Float32Array(STROKE_PARAM_FLOATS);
  let n = 0;
  const wx = new Float32Array(3), prev = new Float32Array(4);
  for (const c of cands) {
    const stroke = strokes.get(c.id);
    if (!stroke || stroke.kind === 'smear') continue;
    const length = c.count ? c.data[(c.count - 1) * SAMPLE_FLOATS + S_ARC] : 0;
    const mods = hasStrokeParams(stroke);
    if (mods) packStrokeParams(params, 0, stroke, length, seconds);
    const code = idCode(c.id);
    const M = c.model;
    let havePrev = false;
    for (let i = 0; i < c.count; i++) {
      const o = i * SAMPLE_FLOATS;
      let w = c.data[o + S_WIDTH];
      if (mods) {
        const m = strokeMods(params, 0, length > 0 ? c.data[o + S_ARC] / length : 0);
        if (m.alpha <= 0 || m.opacity <= 0) {
          havePrev = false;
          continue;
        }
        w *= m.width;
      }
      const x = c.data[o + S_POS], y = c.data[o + S_POS + 1], z = c.data[o + S_POS + 2];
      wx[0] = M[0] * x + M[4] * y + M[8] * z + M[12];
      wx[1] = M[1] * x + M[5] * y + M[9] * z + M[13];
      wx[2] = M[2] * x + M[6] * y + M[10] * z + M[14];
      const single = c.count === 1;
      if (havePrev || single) {
        const k = n * AUX_SEG_FLOATS;
        if (single) {
          out[k] = wx[0]; out[k + 1] = wx[1]; out[k + 2] = wx[2]; out[k + 3] = w;
        } else {
          out[k] = prev[0]; out[k + 1] = prev[1]; out[k + 2] = prev[2]; out[k + 3] = prev[3];
        }
        out[k + 4] = wx[0]; out[k + 5] = wx[1]; out[k + 6] = wx[2]; out[k + 7] = w;
        bits[k + 8] = code;
        n++;
      }
      prev[0] = wx[0]; prev[1] = wx[1]; prev[2] = wx[2]; prev[3] = w;
      havePrev = true;
    }
  }
  return out.subarray(0, n * AUX_SEG_FLOATS);
}

const UNIFORM_BYTES = 160;

const WGSL = /* wgsl */ `
struct U { viewProj: mat4x4f, view: mat4x4f, canvas: vec2f, pxScale: f32, near: f32, far: f32, p0: f32, p1: f32, p2: f32 };
@group(0) @binding(0) var<uniform> u: U;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) sa: vec4f,
  @location(1) @interpolate(flat) sb: vec4f,
  @location(2) @interpolate(flat) id: u32,
};

fn toPx(c: vec4f) -> vec2f {
  return vec2f((c.x / c.w * 0.5 + 0.5) * u.canvas.x, (1.0 - (c.y / c.w * 0.5 + 0.5)) * u.canvas.y);
}

@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) id: u32) -> VOut {
  var o: VOut;
  o.id = id;
  let ca = u.viewProj * vec4f(a.xyz, 1.0);
  let cb = u.viewProj * vec4f(b.xyz, 1.0);
  if (ca.w <= 1e-6 || cb.w <= 1e-6) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return o;
  }
  let pa = toPx(ca);
  let pb = toPx(cb);
  let ra = max(0.5, 0.5 * a.w * u.pxScale / ca.w);
  let rb = max(0.5, 0.5 * b.w * u.pxScale / cb.w);
  let za = -(u.view * vec4f(a.xyz, 1.0)).z;
  let zb = -(u.view * vec4f(b.xyz, 1.0)).z;
  let d = pb - pa;
  let L = length(d);
  let t = select(vec2f(1.0, 0.0), d / max(L, 1e-9), L > 1e-5);
  let n = vec2f(-t.y, t.x);
  let R = max(ra, rb) + 1.0;
  var C = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let c = C[vi];
  let p = mix(pa - t * R, pb + t * R, c.x) + n * mix(-R, R, c.y);
  o.pos = vec4f(p.x / u.canvas.x * 2.0 - 1.0, 1.0 - p.y / u.canvas.y * 2.0, 0.5, 1.0);
  o.sa = vec4f(pa, ra, za);
  o.sb = vec4f(pb, rb, zb);
  return o;
}

struct FOut {
  @location(0) depth: vec4f,
  @location(1) id: vec4f,
  @builtin(frag_depth) fd: f32,
};

@fragment fn fs(i: VOut) -> FOut {
  let p = i.pos.xy;
  let ab = i.sb.xy - i.sa.xy;
  let l2 = dot(ab, ab);
  var h = 0.0;
  if (l2 > 1e-9) { h = clamp(dot(p - i.sa.xy, ab) / l2, 0.0, 1.0); }
  let r = mix(i.sa.z, i.sb.z, h);
  if (length(p - (i.sa.xy + ab * h)) > r) { discard; }
  let z = mix(i.sa.w, i.sb.w, h);
  var o: FOut;
  let span = u.far - u.near;
  var nz = 0.0;
  if (span > 0.0) { nz = (z - u.near) / span; }
  let v = 1.0 - clamp(nz, 0.0, 1.0);
  let q = round(v * 65535.0);
  let hi = floor(q / 256.0);
  let lo = q - hi * 256.0;
  o.depth = vec4f(hi / 255.0, lo / 255.0, 1.0, 1.0);
  let c = i.id;
  o.id = vec4f(f32((c >> 16u) & 255u) / 255.0, f32((c >> 8u) & 255u) / 255.0, f32(c & 255u) / 255.0, 1.0);
  let zz = max(z, 0.0);
  o.fd = clamp(zz / (zz + max(u.far, 1e-3)), 0.0, 1.0);
  return o;
}
`;

class AuxPassRenderer {
  private pipeline: GPURenderPipeline;
  private uniform: GPUBuffer;
  private bindGroup: GPUBindGroup;
  private segs: GPUBuffer | null = null;
  private segCap = 0;
  private depthTex: GPUTexture | null = null;
  private scratch: GPUTexture | null = null;

  constructor(private device: GPUDevice) {
    const module = device.createShaderModule({ label: 'aux passes', code: WGSL });
    this.pipeline = device.createRenderPipeline({
      label: 'aux passes (depth + id)',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs',
        buffers: [{
          arrayStride: AUX_SEG_FLOATS * 4,
          stepMode: 'instance',
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x4' },
            { shaderLocation: 1, offset: 16, format: 'float32x4' },
            { shaderLocation: 2, offset: 32, format: 'uint32' },
          ],
        }],
      },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }, { format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.uniform = device.createBuffer({ label: 'aux uniform', size: UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.bindGroup = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uniform } }] });
  }

  private sized(tex: GPUTexture | null, w: number, h: number, format: GPUTextureFormat, label: string): GPUTexture {
    if (tex && tex.width === w && tex.height === h) return tex;
    tex?.destroy();
    return this.device.createTexture({ label, size: { width: w, height: h }, format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
  }

  render(segments: Float32Array, vp: ViewProjection, size: FrameSize, t: AuxPassTargets, near: number, far: number) {
    const W = Math.max(1, Math.round(size.canvasW)), H = Math.max(1, Math.round(size.canvasH));
    const count = segments.length / AUX_SEG_FLOATS;
    if (count > 0) {
      if (!this.segs || segments.byteLength > this.segCap) {
        this.segs?.destroy();
        this.segCap = Math.max(segments.byteLength * 2, 4096);
        this.segs = this.device.createBuffer({ label: 'aux segments', size: this.segCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      this.device.queue.writeBuffer(this.segs, 0, segments.buffer, segments.byteOffset, segments.byteLength);
    }
    const u = new Float32Array(UNIFORM_BYTES / 4);
    u.set(vp.viewProj as Float32Array, 0);
    u.set(vp.view as Float32Array, 16);
    u[32] = W; u[33] = H; u[34] = vp.pxScale; u[35] = near; u[36] = far;
    this.device.queue.writeBuffer(this.uniform, 0, u);
    this.depthTex = this.sized(this.depthTex, W, H, 'depth24plus', 'aux depth buffer');
    let scratchView: GPUTextureView | null = null;
    if (!t.depth || !t.id) {
      this.scratch = this.sized(this.scratch, W, H, 'rgba8unorm', 'aux scratch');
      scratchView = this.scratch.createView();
    }
    const enc = this.device.createCommandEncoder({ label: 'aux passes' });
    const pass = enc.beginRenderPass({
      label: 'aux passes',
      colorAttachments: [
        { view: t.depth ?? scratchView!, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } },
        { view: t.id ?? scratchView!, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } },
      ],
      depthStencilAttachment: { view: this.depthTex.createView(), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 },
    });
    if (count > 0 && this.segs) {
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, this.bindGroup);
      pass.setVertexBuffer(0, this.segs);
      pass.draw(6, count);
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}

const renderers = new WeakMap<GPUDevice, AuxPassRenderer>();

/** Render the requested aux passes for a prepared frame (called by engine.renderFrame for `opts.aux`). */
export function renderAuxPasses(
  device: GPUDevice, doc: PDDocument, scene: EvaluatedScene, cands: AuxCandidate[], vp: ViewProjection, size: FrameSize, t: AuxPassTargets,
): void {
  if (!t.depth && !t.id) return;
  let r = renderers.get(device);
  if (!r) renderers.set(device, (r = new AuxPassRenderer(device)));
  const strokes = new Map<string, Stroke>();
  for (const es of scene.strokes) if (!strokes.has(es.stroke.id)) strokes.set(es.stroke.id, es.stroke);
  // echo copies pick as their source stroke: fall back to the document's stroke for the reveal
  for (const c of cands) if (!strokes.has(c.id)) {
    const s = doc.strokes.find((x) => x.id === c.id);
    if (s) strokes.set(c.id, s);
  }
  const seconds = scene.time / Math.max(1, scene.settings.fps);
  const segs = buildAuxSegments(cands, strokes, seconds);
  const near = t.depthRange?.[0] ?? vp.camera.near;
  const far = t.depthRange?.[1] ?? vp.camera.far;
  t.onRange?.(near, far);
  r.render(segs, vp, size, t, near, far);
}
