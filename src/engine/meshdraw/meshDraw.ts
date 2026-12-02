/**
 * Draws imported meshes (surface nodes with shape 'mesh') in the viewports: flat shaded (headlight on
 * the face normal), wireframe, or the base colour texture; hidden draws nothing. In file renders only
 * nodes with `meshRender` are drawn. Its own pass with its own depth buffer runs right after the
 * background, so strokes always draw over the model (painter order, DECISIONS "(3D) No depth buffer");
 * the "invisible blocker" depth for strokes is in blocker.ts.
 *
 * The engine calls `encode()` from drawLayers (engine.ts); positions follow the frame's pose
 * (engine/scene/mesh/store.ts, CPU skinning / morphs, cached per frame).
 */
import type { EvaluatedScene } from '../evaluate';
import type { ViewProjection } from '../camera';
import { isMeshNode, meshPoseAt, meshRuntime, type MeshNodeFields, type MeshRuntime } from '../scene/mesh/store';
import type { MeshPose } from '../scene/mesh/types';

export type MeshDisplay = 'flat' | 'wire' | 'texture' | 'hidden';

const SHADER = /* wgsl */ `
struct U {
  mvp: mat4x4f,
  mv: mat4x4f,
  color: vec4f,
  // x: mode (0 flat, 1 texture, 2 wire), y: has texture
  params: vec4f,
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) vpos: vec3f,
  @location(1) uv: vec2f,
};

@vertex
fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f) -> VOut {
  var o: VOut;
  o.pos = u.mvp * vec4f(p, 1.0);
  o.vpos = (u.mv * vec4f(p, 1.0)).xyz;
  o.uv = uv;
  return o;
}

@fragment
fn fs(i: VOut) -> @location(0) vec4f {
  var c = u.color;
  if (u.params.x > 1.5) {
    return vec4f(c.rgb * c.a, c.a);
  }
  if (u.params.x > 0.5 && u.params.y > 0.5) {
    c = c * textureSample(tex, samp, i.uv);
  }
  let fn_ = normalize(cross(dpdx(i.vpos), dpdy(i.vpos)));
  let l = abs(dot(fn_, normalize(-i.vpos)));
  let shade = 0.35 + 0.65 * l;
  return vec4f(c.rgb * shade * c.a, c.a);
}

@fragment
fn fsDepth(i: VOut) -> @location(0) vec4f {
  return vec4f(0.0);
}
`;

interface GpuMesh {
  rt: MeshRuntime;
  pos: GPUBuffer;
  nrm: GPUBuffer;
  uv: GPUBuffer;
  idx: GPUBuffer;
  wire: GPUBuffer | null;
  wireCount: number;
  pose: MeshPose | null;
  texture: GPUTexture | null;
  textureState: 'none' | 'loading' | 'ready';
}

interface NodeDraw {
  uniform: GPUBuffer;
  bind: GPUBindGroup | null;
  bindTex: GPUTexture | null;
}

/** Called when a texture finished decoding (the editor requests a redraw). */
export const meshDrawListeners = new Set<() => void>();

export function meshDisplayOf(n: MeshNodeFields): MeshDisplay {
  const d = n.meshDisplay;
  return d === 'wire' || d === 'texture' || d === 'hidden' ? d : 'flat';
}

/** Mesh nodes displayed in this picture (visible, loaded; in file renders only with meshRender). */
export function meshesToDraw(scene: EvaluatedScene, final: boolean): (MeshNodeFields & { id: string })[] {
  const out: (MeshNodeFields & { id: string })[] = [];
  for (const n of scene.nodes.values()) {
    if (!isMeshNode(n) || n.visible === false || !meshRuntime(n)) continue;
    if (drawnIn(n, final)) out.push(n as MeshNodeFields & { id: string });
  }
  return out;
}

/** Mesh nodes that hide strokes behind them (loaded, not hidden in the outliner; display mode does not matter). */
export function blockersIn(scene: EvaluatedScene): (MeshNodeFields & { id: string })[] {
  const out: (MeshNodeFields & { id: string })[] = [];
  for (const n of scene.nodes.values()) {
    if (isMeshNode(n) && n.meshBlocker === true && n.visible !== false && meshRuntime(n)) out.push(n as MeshNodeFields & { id: string });
  }
  return out;
}

export class MeshDrawPass {
  private module: GPUShaderModule;
  private layout: GPUBindGroupLayout;
  private pipelineLayout: GPUPipelineLayout;
  private pipelines = new Map<string, GPURenderPipeline>();
  private meshes = new Map<string, GpuMesh>();
  private nodes = new Map<string, NodeDraw>();
  private sampler: GPUSampler;
  private white: GPUTexture;
  private depth: GPUTexture | null = null;
  private blocker: GPUTexture | null = null;

  constructor(private device: GPUDevice) {
    this.module = device.createShaderModule({ label: 'mesh draw', code: SHADER });
    this.layout = device.createBindGroupLayout({
      label: 'mesh draw',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
    this.white = device.createTexture({ size: { width: 1, height: 1 }, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.white }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, { width: 1, height: 1 });
  }

  /** `format` null = depth-only pass (blockers): no colour target. */
  private pipeline(format: GPUTextureFormat | null, kind: 'tri' | 'wire' | 'depth'): GPURenderPipeline {
    const key = `${format}|${kind}`;
    let p = this.pipelines.get(key);
    if (p) return p;
    const blend: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } };
    p = this.device.createRenderPipeline({
      label: `mesh ${kind} ${format ?? 'depth only'}`,
      layout: this.pipelineLayout,
      vertex: {
        module: this.module, entryPoint: 'vs',
        buffers: [
          { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
          { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
          { arrayStride: 8, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] },
        ],
      },
      fragment: format
        ? { module: this.module, entryPoint: kind === 'depth' ? 'fsDepth' : 'fs', targets: [{ format, blend, writeMask: kind === 'depth' ? 0 : GPUColorWrite.ALL }] }
        : undefined,
      primitive: { topology: kind === 'wire' ? 'line-list' : 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: kind !== 'wire', depthCompare: 'less-equal' },
    });
    this.pipelines.set(key, p);
    return p;
  }

  private gpuMesh(rt: MeshRuntime): GpuMesh {
    let g = this.meshes.get(rt.key);
    if (g && g.rt === rt) return g;
    if (g) this.free(g);
    const V = rt.model.vertexCount;
    const mk = (bytes: number, usage: number, label: string) => this.device.createBuffer({ label, size: Math.max(16, Math.ceil(bytes / 4) * 4), usage });
    const vb = GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST;
    const uv = mk(V * 8, vb, 'mesh uv');
    if (rt.model.uvs) this.device.queue.writeBuffer(uv, 0, rt.model.uvs as Float32Array<ArrayBuffer>);
    const idx = mk(rt.model.indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, 'mesh indices');
    this.device.queue.writeBuffer(idx, 0, rt.model.indices as Uint32Array<ArrayBuffer>);
    g = { rt, pos: mk(V * 12, vb, 'mesh positions'), nrm: mk(V * 12, vb, 'mesh normals'), uv, idx, wire: null, wireCount: 0, pose: null, texture: null, textureState: 'none' };
    this.meshes.set(rt.key, g);
    return g;
  }

  private free(g: GpuMesh) {
    g.pos.destroy();
    g.nrm.destroy();
    g.uv.destroy();
    g.idx.destroy();
    g.wire?.destroy();
    g.texture?.destroy();
  }

  private wireIndices(g: GpuMesh): GPUBuffer {
    if (g.wire) return g.wire;
    const idx = g.rt.model.indices;
    const seen = new Set<number>();
    const V = g.rt.model.vertexCount;
    const lines: number[] = [];
    const big = V > 94906265; // a * V + b must stay an exact integer
    for (let t = 0; t + 2 < idx.length; t += 3) {
      for (const [a0, b0] of [[idx[t], idx[t + 1]], [idx[t + 1], idx[t + 2]], [idx[t + 2], idx[t]]]) {
        const a = Math.min(a0, b0), b = Math.max(a0, b0);
        if (!big) {
          const k = a * V + b;
          if (seen.has(k)) continue;
          seen.add(k);
        }
        lines.push(a, b);
      }
    }
    const data = Uint32Array.from(lines);
    g.wire = this.device.createBuffer({ label: 'mesh wire', size: Math.max(16, data.byteLength), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(g.wire, 0, data);
    g.wireCount = data.length;
    return g.wire;
  }

  private ensureTexture(g: GpuMesh) {
    const t = g.rt.model.texture;
    if (!t || g.textureState !== 'none' || typeof createImageBitmap === 'undefined') return;
    g.textureState = 'loading';
    void createImageBitmap(new Blob([t.bytes as Uint8Array<ArrayBuffer>], { type: t.mime }), { imageOrientation: 'none' })
      .then((bmp) => {
        if (this.meshes.get(g.rt.key) !== g) return;
        const tex = this.device.createTexture({
          label: 'mesh base colour', size: { width: bmp.width, height: bmp.height }, format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        });
        this.device.queue.copyExternalImageToTexture({ source: bmp, flipY: false }, { texture: tex, premultipliedAlpha: true }, { width: bmp.width, height: bmp.height });
        g.texture = tex;
        g.textureState = 'ready';
        for (const cb of meshDrawListeners) cb();
      })
      .catch(() => {
        g.textureState = 'ready';
      });
  }

  private depthTexture(t: GPUTexture | null, w: number, h: number, label: string): GPUTexture {
    if (t && t.width === w && t.height === h) return t;
    t?.destroy();
    return this.device.createTexture({ label, size: { width: w, height: h }, format: DEPTH_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT });
  }


  /** Draw the frame's displayed meshes into `outView` (colour loaded) with their own depth buffer. */
  encode(encoder: GPUCommandEncoder, outView: GPUTextureView, format: GPUTextureFormat, width: number, height: number, scene: EvaluatedScene, vp: ViewProjection, final: boolean): void {
    const list = meshesToDraw(scene, final);
    if (!list.length) return;
    this.depth = this.depthTexture(this.depth, width, height, 'mesh depth');
    const pass = encoder.beginRenderPass({
      label: 'meshes',
      colorAttachments: [{ view: outView, loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: { view: this.depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    for (const n of list) this.drawNode(pass, n, format, scene, vp, meshDisplayOf(n));
    pass.end();
  }

  /**
   * Invisible blockers (`meshBlocker`): depth of those meshes for this camera, in its own submit, for
   * stroke passes to test against (engine.ts attaches it read-only; gpu/records.ts passDepth). Null when
   * the scene has no blocker.
   */
  blockerDepth(width: number, height: number, scene: EvaluatedScene, vp: ViewProjection): GPUTextureView | null {
    const list = blockersIn(scene);
    if (!list.length) return null;
    this.blocker = this.depthTexture(this.blocker, width, height, 'mesh blocker depth');
    const view = this.blocker.createView();
    const encoder = this.device.createCommandEncoder({ label: 'mesh blockers' });
    const pass = encoder.beginRenderPass({
      label: 'mesh blockers', colorAttachments: [],
      depthStencilAttachment: { view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    for (const n of list) this.drawNode(pass, n, null, scene, vp, 'hidden');
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    return view;
  }

  private drawNode(pass: GPURenderPassEncoder, n: MeshNodeFields & { id: string }, format: GPUTextureFormat | null, scene: EvaluatedScene, vp: ViewProjection, display: MeshDisplay) {
    const rt = meshRuntime(n);
    if (!rt) return;
    const g = this.gpuMesh(rt);
    const pose = meshPoseAt(rt, n, scene.time, scene.settings.fps);
    if (g.pose !== pose) {
      this.device.queue.writeBuffer(g.pos, 0, pose.positions as Float32Array<ArrayBuffer>);
      this.device.queue.writeBuffer(g.nrm, 0, pose.normals as Float32Array<ArrayBuffer>);
      g.pose = pose;
    }
    if (display === 'texture') this.ensureTexture(g);
    const nd = this.nodeDraw(n.id, g);
    const world = scene.worldMatrices.get(n.id);
    const model = new Float32Array(16);
    if (world) model.set(world as ArrayLike<number>);
    else for (const k of [0, 5, 10, 15]) model[k] = 1;
    const mv = mul4(vp.view as Float32Array, model);
    const mvp = mul4(vp.proj as Float32Array, mv);
    const col = (Array.isArray(n.meshColor) ? n.meshColor : rt.model.baseColor) as number[];
    const u = new Float32Array(40);
    u.set(mvp, 0);
    u.set(mv, 16);
    u.set([col[0] ?? 0.7, col[1] ?? 0.7, col[2] ?? 0.7, (col[3] ?? 1) * (display === 'wire' ? 0.7 : 1)], 32);
    u.set([display === 'wire' ? 2 : display === 'texture' ? 1 : 0, g.texture ? 1 : 0, 0, 0], 36);
    this.device.queue.writeBuffer(nd.uniform, 0, u);
    pass.setBindGroup(0, nd.bind!);
    pass.setVertexBuffer(0, g.pos);
    pass.setVertexBuffer(1, g.nrm);
    pass.setVertexBuffer(2, g.uv);
    pass.setIndexBuffer(g.idx, 'uint32');
    if (display === 'wire' && format) {
      // depth first so lines on the far side stay hidden, then the lines
      pass.setPipeline(this.pipeline(format, 'depth'));
      pass.drawIndexed(rt.model.indices.length);
      pass.setPipeline(this.pipeline(format, 'wire'));
      pass.setIndexBuffer(this.wireIndices(g), 'uint32');
      pass.drawIndexed(g.wireCount);
    } else {
      pass.setPipeline(this.pipeline(format, display === 'hidden' ? 'depth' : 'tri'));
      pass.drawIndexed(rt.model.indices.length);
    }
  }

  private nodeDraw(id: string, g: GpuMesh): NodeDraw {
    let nd = this.nodes.get(id);
    if (!nd) {
      nd = { uniform: this.device.createBuffer({ label: 'mesh uniform', size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), bind: null, bindTex: null };
      this.nodes.set(id, nd);
    }
    const tex = g.texture ?? this.white;
    if (!nd.bind || nd.bindTex !== tex) {
      nd.bind = this.device.createBindGroup({
        layout: this.layout,
        entries: [{ binding: 0, resource: { buffer: nd.uniform } }, { binding: 1, resource: tex.createView() }, { binding: 2, resource: this.sampler }],
      });
      nd.bindTex = tex;
    }
    return nd;
  }

  destroy() {
    for (const g of this.meshes.values()) this.free(g);
    this.meshes.clear();
    for (const n of this.nodes.values()) n.uniform.destroy();
    this.nodes.clear();
    this.white.destroy();
    this.depth?.destroy();
    this.blocker?.destroy();
  }
}

export const DEPTH_FORMAT: GPUTextureFormat = 'depth24plus';

function drawnIn(n: MeshNodeFields, final: boolean): boolean {
  return meshDisplayOf(n) !== 'hidden' && (!final || n.meshRender === true);
}

/** Column-major 4x4 product a x b (float32). */
function mul4(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
