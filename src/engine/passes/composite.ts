/**
 * Texture compositing: layer targets onto the frame (layer opacity + blend mode), accumulation
 * (pass -> accumulator, additive or running average), resolve (accumulator x scale), bake images
 * (textured quad through a matrix). All colours are premultiplied.
 *
 * Modes: the style blend modes (normal/add/screen/multiply/erase, gpu/records.ts), plus
 *   'replace'    write the source (no blending),
 *   'accum-add'  dst += src           (RGBA32F with float32-blendable),
 *   'accum-avg'  dst = mix(dst, src, w), w = blend constant 1/(k+1)   (RGBA16F running average).
 */
import { blendState } from '../gpu/records';
import { UniformRing } from '../gpu/uniformRing';

const FULLSCREEN_WGSL = /* wgsl */ `
struct U { scale: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var tex: texture_2d<f32>;
struct VO { @builtin(position) pos: vec4f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VO;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  return textureLoad(tex, vec2i(i.pos.xy), 0) * u.scale;
}
`;

const QUAD_WGSL = /* wgsl */ `
struct U { m: mat4x4f, scale: vec4f, uv: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var c = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  var o: VO;
  o.pos = u.m * vec4f(c[vi], 0.0, 1.0);
  let t = c[vi] * 0.5 + 0.5;
  o.uv = vec2f(mix(u.uv.x, u.uv.z, t.x), mix(u.uv.w, u.uv.y, t.y));
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  return textureSample(tex, smp, i.uv) * u.scale;
}
`;

function compositeBlend(mode: string): GPUBlendState | undefined {
  switch (mode) {
    case 'replace':
      return undefined;
    case 'accum-add':
      return { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
    case 'accum-avg': {
      const c: GPUBlendComponent = { srcFactor: 'constant', dstFactor: 'one-minus-constant', operation: 'add' };
      return { color: c, alpha: c };
    }
    default:
      return blendState(mode);
  }
}

export class Compositor {
  private ring: UniformRing;
  private fsModule: GPUShaderModule;
  private quadModule: GPUShaderModule;
  private fsLayout: GPUBindGroupLayout;
  private quadLayout: GPUBindGroupLayout;
  private pipelines = new Map<string, GPURenderPipeline>();
  private fsBinds = new WeakMap<GPUTextureView, GPUBindGroup>();
  private quadBinds = new WeakMap<GPUTextureView, GPUBindGroup>();
  readonly sampler: GPUSampler;

  constructor(private device: GPUDevice) {
    this.ring = new UniformRing(device, 1024, 'composite uniforms');
    this.fsModule = device.createShaderModule({ label: 'composite fullscreen', code: FULLSCREEN_WGSL });
    this.quadModule = device.createShaderModule({ label: 'composite quad', code: QUAD_WGSL });
    const F = GPUShaderStage.FRAGMENT, V = GPUShaderStage.VERTEX;
    this.fsLayout = device.createBindGroupLayout({
      label: 'composite fullscreen',
      entries: [
        { binding: 0, visibility: F, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 16 } },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    this.quadLayout = device.createBindGroupLayout({
      label: 'composite quad',
      entries: [
        { binding: 0, visibility: V | F, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 96 } },
        { binding: 1, visibility: F, texture: { sampleType: 'float' } },
        { binding: 2, visibility: F, sampler: { type: 'filtering' } },
      ],
    });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  private pipeline(kind: 'fs' | 'quad', format: GPUTextureFormat, mode: string): GPURenderPipeline {
    const key = `${kind}|${format}|${mode}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const module = kind === 'fs' ? this.fsModule : this.quadModule;
      p = this.device.createRenderPipeline({
        label: `composite ${key}`,
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [kind === 'fs' ? this.fsLayout : this.quadLayout] }),
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format, blend: compositeBlend(mode) }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(key, p);
    }
    return p;
  }

  /**
   * Same-size texture onto the pass target, pixel for pixel. `scale` multiplies rgba (premultiplied:
   * opacity and resolve factors go in all four). For 'accum-avg' set the blend constant first.
   */
  fullscreen(pass: GPURenderPassEncoder, format: GPUTextureFormat, mode: string, view: GPUTextureView, scale: [number, number, number, number]): void {
    let bind = this.fsBinds.get(view);
    if (!bind) {
      bind = this.device.createBindGroup({ layout: this.fsLayout, entries: [{ binding: 0, resource: { buffer: this.ring.buffer, size: 16 } }, { binding: 1, resource: view }] });
      this.fsBinds.set(view, bind);
    }
    const off = this.ring.push(new Float32Array(scale));
    pass.setPipeline(this.pipeline('fs', format, mode));
    pass.setBindGroup(0, bind, [off]);
    pass.draw(3);
  }

  /** A filterable texture on a quad: corners (-1..1)^2 through `m` (to clip space). */
  quad(
    pass: GPURenderPassEncoder, format: GPUTextureFormat, mode: string, view: GPUTextureView, m: Float32Array,
    scale: [number, number, number, number], uv: [number, number, number, number] = [0, 0, 1, 1],
  ): void {
    let bind = this.quadBinds.get(view);
    if (!bind) {
      bind = this.device.createBindGroup({
        layout: this.quadLayout,
        entries: [{ binding: 0, resource: { buffer: this.ring.buffer, size: 96 } }, { binding: 1, resource: view }, { binding: 2, resource: this.sampler }],
      });
      this.quadBinds.set(view, bind);
    }
    const data = new Float32Array(24);
    data.set(m, 0);
    data.set(scale, 16);
    data.set(uv, 20);
    const off = this.ring.push(data);
    pass.setPipeline(this.pipeline('quad', format, mode));
    pass.setBindGroup(0, bind, [off]);
    pass.draw(6);
  }

  /** Call after each queue.submit() that used this compositor. */
  submitted(): void {
    this.ring.reset();
  }

  destroy(): void {
    this.ring.destroy();
  }
}

/** Pool of same-size render targets (layer, pass and accumulation textures). */
export class TargetPool {
  private free = new Map<string, GPUTexture[]>();
  private used: GPUTexture[] = [];
  constructor(private device: GPUDevice) {}
  get(width: number, height: number, format: GPUTextureFormat, label = 'target'): GPUTexture {
    const key = `${width}x${height}|${format}`;
    const list = this.free.get(key);
    const t =
      list?.pop() ??
      this.device.createTexture({
        label,
        size: { width, height },
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      });
    this.used.push(t);
    return t;
  }
  /** Return every texture handed out since the last call (after the frame's last submit). */
  releaseAll(): void {
    for (const t of this.used) {
      const key = `${t.width}x${t.height}|${t.format}`;
      let list = this.free.get(key);
      if (!list) this.free.set(key, (list = []));
      list.push(t);
    }
    this.used = [];
    // drop pooled textures of other sizes (canvas resized)
    if (this.free.size > 6) {
      for (const [k, l] of this.free) {
        if (this.free.size <= 4) break;
        for (const t of l) t.destroy();
        this.free.delete(k);
      }
    }
  }
  destroy(): void {
    this.releaseAll();
    for (const l of this.free.values()) for (const t of l) t.destroy();
    this.free.clear();
  }
}
