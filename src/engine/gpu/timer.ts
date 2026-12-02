/**
 * GPU frame timer from timestamp queries (when the device has 'timestamp-query'). A frame is bracketed
 * by two empty compute passes that write a timestamp each, submitted before and after the frame's own
 * work, so the time covers every submit of the frame (bakes, caches, accumulation, the canvas).
 * Results arrive a few frames later (buffers map asynchronously); `ms` is a smoothed value.
 */
const SLOTS = 4;

export class GpuTimer {
  private query: GPUQuerySet;
  private resolve: GPUBuffer;
  private readbacks: { buf: GPUBuffer; busy: boolean }[] = [];
  private slot = 0;
  private open = false;
  /** Smoothed GPU frame time in ms (0 until the first result). */
  ms = 0;
  /** Last raw result in ms. */
  lastMs = 0;

  constructor(private device: GPUDevice) {
    this.query = device.createQuerySet({ type: 'timestamp', count: 2 * SLOTS });
    this.resolve = device.createBuffer({ size: 256 * SLOTS, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    for (let i = 0; i < SLOTS; i++) this.readbacks.push({ buf: device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), busy: false });
  }

  private mark(index: number) {
    const enc = this.device.createCommandEncoder({ label: 'gpu timer' });
    enc.beginComputePass({ timestampWrites: { querySet: this.query, beginningOfPassWriteIndex: index } }).end();
    return enc;
  }

  /** Call before the frame's first submit. Skipped (returns false) while every readback slot is busy. */
  begin(): boolean {
    if (this.open || this.readbacks[this.slot].busy) return false;
    this.device.queue.submit([this.mark(this.slot * 2).finish()]);
    this.open = true;
    return true;
  }

  /** Call after the frame's last submit. */
  end(): void {
    if (!this.open) return;
    this.open = false;
    const s = this.slot;
    this.slot = (this.slot + 1) % SLOTS;
    const enc = this.mark(s * 2 + 1);
    enc.resolveQuerySet(this.query, s * 2, 2, this.resolve, s * 256);
    const rb = this.readbacks[s];
    enc.copyBufferToBuffer(this.resolve, s * 256, rb.buf, 0, 16);
    this.device.queue.submit([enc.finish()]);
    rb.busy = true;
    rb.buf.mapAsync(GPUMapMode.READ).then(
      () => {
        const t = new BigUint64Array(rb.buf.getMappedRange());
        const ns = Number(t[1] - t[0]);
        rb.buf.unmap();
        rb.busy = false;
        if (ns > 0 && ns < 10e9) {
          this.lastMs = ns / 1e6;
          this.ms = this.ms ? this.ms * 0.8 + this.lastMs * 0.2 : this.lastMs;
        }
      },
      () => (rb.busy = false),
    );
  }

  destroy(): void {
    this.query.destroy();
    this.resolve.destroy();
    for (const r of this.readbacks) r.buf.destroy();
  }
}
