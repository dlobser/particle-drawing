/** CPU writers for the StrokeRec struct in common.wgsl.ts (112 bytes = 28 words). */
import type { StyleItem } from '../styles/registry';

export const STROKE_REC_WORDS = 28;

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
}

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

export type BlendModeName = 'normal' | 'add' | 'screen' | 'multiply';

export function blendState(mode: string): GPUBlendState {
  const alpha: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
  switch (mode) {
    case 'add':
      return { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
    case 'screen':
      return { color: { srcFactor: 'one', dstFactor: 'one-minus-src', operation: 'add' }, alpha };
    case 'multiply':
      return { color: { srcFactor: 'dst', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha };
    default:
      return { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha };
  }
}

export const BLEND_MODES: BlendModeName[] = ['normal', 'add', 'screen', 'multiply'];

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
