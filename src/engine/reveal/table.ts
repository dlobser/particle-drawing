/** CPU side of the per-stroke parameter buffer: slot 0 = defaults, then one slot per stroke that needs one. */
import type { Stroke } from '../../core/types';
import { STROKE_PARAM_FLOATS, hasStrokeParams, packStrokeParams, writeDefaultParams } from './params';

export class StrokeParamTable {
  data = new Float32Array(STROKE_PARAM_FLOATS * 64);
  private used = 1;

  /** Start a frame (slot 0 is the defaults). */
  begin() {
    this.used = 1;
    writeDefaultParams(this.data, 0);
  }

  /** Pack an evaluated stroke; returns its slot (0 when it has nothing to say). */
  add(stroke: Stroke, length: number, seconds: number): number {
    if (!hasStrokeParams(stroke)) return 0;
    const slot = this.used++;
    if (this.used * STROKE_PARAM_FLOATS > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    packStrokeParams(this.data, slot, stroke, length, seconds);
    return slot;
  }

  /** Bytes in use this frame. */
  get byteLength() {
    return this.used * STROKE_PARAM_FLOATS * 4;
  }
}
