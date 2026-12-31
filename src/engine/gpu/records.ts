/** CPU writers for the StrokeRec struct in common.wgsl.ts (128 bytes = 32 words). */
import type { StyleItem } from '../styles/registry';

export const STROKE_REC_WORDS = 32;

export function writeStrokeRec(
  f32: Float32Array, u32: Uint32Array, index: number, item: StyleItem, param: number, spacing: number, first: number, count: number,
): void {
  const o = index * STROKE_REC_WORDS;
  f32.set(item.model as Float32Array, o);
  u32[o + 16] = item.sampleOffset;
  u32[o + 17] = Math.max(1, item.sampleCount);
  u32[o + 18] = item.seed >>> 0;
  u32[o + 19] = param;
  f32[o + 20] = item.length;
  f32[o + 21] = spacing;
  u32[o + 22] = first;
  u32[o + 23] = count;
  u32[o + 24] = item.paramSlot ?? 0;
  u32[o + 25] = item.flags ?? 0;
  f32[o + 28] = item.unitScale && item.unitScale > 0 ? item.unitScale : 1;
}

/** StrokeRec.flags bits. */
export const REC_FLAG_NO_PASS_SEED = 1;

/** A storage buffer that grows (power of two) and re-creates itself when too small. */
export class GrowableBuffer {
  buffer: GPUBuffer;
  private size: number;
  constructor(private device: GPUDevice, private label: string, initialBytes = 4096, private usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST) {
    this.size = initialBytes;
    this.buffer = device.createBuffer({ label, size: initialBytes, usage: this.usage });
  }
  /** Ensure capacity; returns true if the GPUBuffer object changed (rebuild bind groups). */
  ensure(bytes: number): boolean {
    if (bytes <= this.size) return false;
    let s = this.size;
    while (s < bytes) s *= 2;
    this.buffer.destroy();
    this.size = s;
    this.buffer = this.device.createBuffer({ label: this.label, size: s, usage: this.usage });
    return true;
  }
  destroy() {
    this.buffer.destroy();
  }
}

export type BlendModeName = 'normal' | 'add' | 'screen' | 'multiply' | 'erase';

export function blendState(mode: string): GPUBlendState {
  const alpha: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
  switch (mode) {
    case 'add':
      return { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
    case 'screen':
      return { color: { srcFactor: 'one', dstFactor: 'one-minus-src', operation: 'add' }, alpha };
    case 'multiply':
      return { color: { srcFactor: 'dst', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha };
    case 'erase': {
      // removes what is underneath in proportion to the source alpha (colour is ignored)
      const erase: GPUBlendComponent = { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha', operation: 'add' };
      return { color: erase, alpha: erase };
    }
    default:
      return { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha };
  }
}

export const BLEND_MODES: BlendModeName[] = ['normal', 'add', 'screen', 'multiply', 'erase'];

/** Blend mode name, falling back to normal for unknown values. */
export function blendName(v: unknown): BlendModeName {
  return (BLEND_MODES as string[]).includes(v as string) ? (v as BlendModeName) : 'normal';
}

/**
 * Depth attachment format of the render pass being encoded, or null. Set by the engine around stroke
 * draws into passes that carry the mesh blockers' depth (engine/meshdraw/meshDraw.ts blockerDepth), so
 * every style's PipelineSet picks a depth-testing variant without style changes.
 */
export const passDepth: { format: GPUTextureFormat | null } = { format: null };

/**
 * Render pipelines of one shader for any (target format, blend mode), created on first use.
 * Styles draw into the canvas format, the rgba16float layer/pass targets and bake textures.
 */
export class PipelineSet {
  private cache = new Map<string, GPURenderPipeline>();
  constructor(
    private device: GPUDevice,
    private label: string,
    private layout: GPUPipelineLayout,
    private module: GPUShaderModule,
    private extra: { vs?: string; fs?: string; topology?: GPUPrimitiveTopology; constants?: Record<string, number> } = {},
  ) {}
  private pending = new Set<string>();
  private descriptor(format: GPUTextureFormat, blend: string, depth: GPUTextureFormat | null | undefined): GPURenderPipelineDescriptor {
    return {
      label: `${this.label} ${blend} ${format}`,
      layout: this.layout,
      vertex: { module: this.module, entryPoint: this.extra.vs ?? 'vs', constants: this.extra.constants },
      fragment: { module: this.module, entryPoint: this.extra.fs ?? 'fs', targets: [{ format, blend: blendState(blend) }] },
      primitive: { topology: this.extra.topology ?? 'triangle-list' },
      // mesh blockers (engine/meshdraw): strokes test against the blockers' depth, never write it
      depthStencil: depth ? { format: depth, depthWriteEnabled: false, depthCompare: 'less' } : undefined,
    };
  }
  get(format: GPUTextureFormat, blend: string): GPURenderPipeline {
    const depth = passDepth.format;
    const key = `${format}|${blend}|${depth ?? ''}`;
    let p = this.cache.get(key);
    if (!p) {
      p = this.device.createRenderPipeline(this.descriptor(format, blend, depth));
      this.cache.set(key, p);
    }
    return p;
  }
  /**
   * For shaders that take seconds to compile (see BackgroundComputePipeline): the pipeline, or null
   * while it compiles in the background (skip the draw; `onReady` asks for a new frame).
   */
  getWhenReady(format: GPUTextureFormat, blend: string, onReady?: () => void): GPURenderPipeline | null {
    const depth = passDepth.format;
    const key = `${format}|${blend}|${depth ?? ''}`;
    const p = this.cache.get(key);
    if (p) return p;
    if (typeof this.device.createRenderPipelineAsync !== 'function') return this.get(format, blend);
    if (!this.pending.has(key)) {
      this.pending.add(key);
      this.device.createRenderPipelineAsync(this.descriptor(format, blend, depth)).then(
        (made) => {
          this.cache.set(key, made);
          this.pending.delete(key);
          onReady?.();
        },
        (err) => console.error(`[engine] pipeline "${this.label}" failed`, err),
      );
    }
    return null;
  }
}

/**
 * A compute pipeline compiled in the background. The shaders that include every modifier (forces,
 * fields...) take seconds to compile the first time (10 s and more on integrated GPUs, until the
 * browser has them in its shader cache), and `createComputePipeline` does that work on the browser's
 * GPU process, which freezes every tab and the browser's own window. `createComputePipelineAsync`
 * compiles off that thread: `pipeline` is null until it is done, then `onReady` runs once.
 */
export class BackgroundComputePipeline {
  pipeline: GPUComputePipeline | null = null;
  constructor(device: GPUDevice, descriptor: GPUComputePipelineDescriptor, onReady?: () => void) {
    if (typeof device.createComputePipelineAsync !== 'function') {
      this.pipeline = device.createComputePipeline(descriptor);
      return;
    }
    device.createComputePipelineAsync(descriptor).then(
      (p) => {
        this.pipeline = p;
        onReady?.();
      },
      (err) => console.error(`[engine] pipeline "${descriptor.label ?? ''}" failed`, err),
    );
  }
}

/**
 * Upload stroke records. The WGSL binary search runs over arrayLength(&strokes) (the whole
 * buffer), so unused tail records get first = 0xffffffff to stay out of every search.
 */
export function uploadRecords(device: GPUDevice, buffer: GPUBuffer, records: Float32Array<ArrayBuffer>, used: number): void {
  device.queue.writeBuffer(buffer, 0, records);
  const cap = Math.floor(buffer.size / (STROKE_REC_WORDS * 4));
  if (cap > used) {
    const pad = new Uint32Array((cap - used) * STROKE_REC_WORDS);
    for (let i = 0; i < cap - used; i++) pad[i * STROKE_REC_WORDS + 22] = 0xffffffff;
    device.queue.writeBuffer(buffer, used * STROKE_REC_WORDS * 4, pad);
  }
}
