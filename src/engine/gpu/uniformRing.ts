/**
 * Small per-draw uniforms through one buffer and dynamic offsets. Writes are queued with
 * queue.writeBuffer, which is ordered with submits, so the ring is reset after every submit.
 */
export const RING_STRIDE = 256;

export class UniformRing {
  readonly buffer: GPUBuffer;
  private next = 0;
  constructor(private device: GPUDevice, private slots = 512, label = 'uniform ring') {
    this.buffer = device.createBuffer({ label, size: slots * RING_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }
  /** Write `data` (<= 256 bytes) into the next slot; returns its byte offset. */
  push(data: Float32Array): number {
    if (this.next >= this.slots) throw new Error('UniformRing full: submit and reset() more often');
    const off = this.next * RING_STRIDE;
    this.next++;
    this.device.queue.writeBuffer(this.buffer, off, data as Float32Array<ArrayBuffer>);
    return off;
  }
  /** Call after queue.submit(). */
  reset() {
    this.next = 0;
  }
  destroy() {
    this.buffer.destroy();
  }
}
