/**
 * CPU mirror of the GPU sample buffer with a simple first-fit allocator.
 * Ranges are in samples (SAMPLE_FLOATS floats each). Dirty ranges are uploaded by the engine.
 */
import { SAMPLE_FLOATS } from './layout';

export class SampleArena {
  cpu: Float32Array<ArrayBuffer>;
  private top = 0;
  private free: { offset: number; size: number }[] = [];
  private dirtyLo = Infinity;
  private dirtyHi = 0;
  /** Set when the array was reallocated (GPU buffer must be recreated). */
  grew = true;

  constructor(initialSamples = 1 << 15) {
    this.cpu = new Float32Array(initialSamples * SAMPLE_FLOATS);
  }

  get capacity() {
    return this.cpu.length / SAMPLE_FLOATS;
  }

  alloc(size: number): number {
    for (let i = 0; i < this.free.length; i++) {
      const f = this.free[i];
      if (f.size >= size) {
        const offset = f.offset;
        if (f.size === size) this.free.splice(i, 1);
        else {
          f.offset += size;
          f.size -= size;
        }
        return offset;
      }
    }
    const offset = this.top;
    this.top += size;
    if (this.top > this.capacity) {
      let cap = this.capacity;
      while (cap < this.top) cap *= 2;
      const next = new Float32Array(cap * SAMPLE_FLOATS);
      next.set(this.cpu);
      this.cpu = next;
      this.grew = true;
    }
    return offset;
  }

  release(offset: number, size: number) {
    if (size <= 0) return;
    this.free.push({ offset, size });
    if (this.free.length > 64) this.coalesce();
  }

  private coalesce() {
    this.free.sort((a, b) => a.offset - b.offset);
    const out: { offset: number; size: number }[] = [];
    for (const f of this.free) {
      const last = out[out.length - 1];
      if (last && last.offset + last.size === f.offset) last.size += f.size;
      else out.push({ ...f });
    }
    this.free = out;
  }

  write(offset: number, data: Float32Array, fromSample = 0, toSample = data.length / SAMPLE_FLOATS) {
    if (toSample <= fromSample) return;
    this.cpu.set(data.subarray(fromSample * SAMPLE_FLOATS, toSample * SAMPLE_FLOATS), (offset + fromSample) * SAMPLE_FLOATS);
    this.dirtyLo = Math.min(this.dirtyLo, offset + fromSample);
    this.dirtyHi = Math.max(this.dirtyHi, offset + toSample);
  }

  /** Returns and clears the dirty sample range, or null. */
  takeDirty(): { from: number; to: number } | null {
    if (this.dirtyHi <= this.dirtyLo) return null;
    const r = { from: this.dirtyLo, to: this.dirtyHi };
    this.dirtyLo = Infinity;
    this.dirtyHi = 0;
    return r;
  }

  get usedSamples() {
    return this.top;
  }
}
