/**
 * Live-stroke fast path. While the pen is down, raw points are resampled incrementally at the
 * bake spacing and appended to a growing sample array. Only the tail changes per pen event, so the
 * engine uploads just that range instead of re-baking anything.
 * Frames assume the surface-local plane (normal +Z), which is where every live stroke is drawn.
 */
import { channelNeutral } from '../../core/channels';
import type { Vec3 } from '../../curves/vec3';
import { writeChannels } from './bakeStroke';
import { SAMPLE_FLOATS, SAMPLE_SPACING, S_NORMAL, S_POS, S_SIDE, S_TAN } from './layout';

export type LiveChannels = Record<string, number>;

const LIVE_CHANNELS = ['width', 'opacity', 'scatter', 'profileMix', 'hue', 'saturation', 'brightness', 'dotSize', 'density', 'jitter'];

export class LiveStrokeBuilder {
  data = new Float32Array(256 * SAMPLE_FLOATS);
  /** Samples fixed so far (excluding the provisional tip). */
  private emitted = 0;
  private lastPoint?: Vec3;
  private lastCh?: LiveChannels;
  private lastArc = 0;
  private nextArc = 0;
  /** Total samples including the provisional tip. */
  count = 0;
  length = 0;

  constructor(public color: readonly number[], public spacing = SAMPLE_SPACING) {}

  /** Append a pen point (surface-local). Returns the first sample index whose data changed. */
  push(p: Vec3, ch: LiveChannels): number {
    const firstChanged = Math.max(0, this.emitted - 1);
    if (!this.lastPoint) {
      this.emit(p, ch, 0);
      this.lastPoint = p;
      this.lastCh = ch;
      this.nextArc = this.spacing;
      this.writeTip(p, ch, 0);
      return 0;
    }
    const a = this.lastPoint, ca = this.lastCh!;
    const seg = Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
    if (seg < 1e-6) {
      this.lastCh = ch;
      this.writeTip(p, ch, this.length);
      return firstChanged;
    }
    const arcB = this.lastArc + seg;
    while (this.nextArc <= arcB) {
      const t = (this.nextArc - this.lastArc) / seg;
      const q: Vec3 = [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t, a[2] + (p[2] - a[2]) * t];
      this.emit(q, mixChannels(ca, ch, t), this.nextArc);
      this.nextArc += this.spacing;
    }
    this.lastArc = arcB;
    this.length = arcB;
    this.lastPoint = p;
    this.lastCh = ch;
    this.writeTip(p, ch, arcB);
    return firstChanged;
  }

  private ensure(samples: number) {
    if (samples * SAMPLE_FLOATS <= this.data.length) return;
    const next = new Float32Array(Math.max(samples, (this.data.length / SAMPLE_FLOATS) * 2) * SAMPLE_FLOATS);
    next.set(this.data);
    this.data = next;
  }

  private emit(p: Vec3, ch: LiveChannels, arc: number) {
    this.ensure(this.emitted + 2);
    this.writeSample(this.emitted, p, ch, arc);
    this.emitted++;
    // the previous sample's tangent can now look ahead
    if (this.emitted >= 2) this.updateTangent(this.emitted - 2);
    this.updateTangent(this.emitted - 1);
  }

  private writeTip(p: Vec3, ch: LiveChannels, arc: number) {
    this.ensure(this.emitted + 1);
    const last = this.emitted - 1;
    const lo = last * SAMPLE_FLOATS;
    const gap = Math.hypot(p[0] - this.data[lo], p[1] - this.data[lo + 1], p[2] - this.data[lo + 2]);
    if (gap < 1e-4) {
      this.count = this.emitted;
      return;
    }
    this.writeSample(this.emitted, p, ch, arc);
    this.count = this.emitted + 1;
    this.updateTangent(this.emitted);
    this.updateTangent(last);
  }

  private writeSample(i: number, p: Vec3, ch: LiveChannels, arc: number) {
    const o = i * SAMPLE_FLOATS;
    this.data[o + S_POS] = p[0];
    this.data[o + S_POS + 1] = p[1];
    this.data[o + S_POS + 2] = p[2];
    this.data[o + S_NORMAL] = 0;
    this.data[o + S_NORMAL + 1] = 0;
    this.data[o + S_NORMAL + 2] = 1;
    writeChannels(this.data, o, { read: (id) => ch[id] ?? channelNeutral(id) }, 0, this.color, arc);
  }

  /** Central-difference tangent over the samples that exist (fixed + tip). */
  private updateTangent(i: number) {
    const n = Math.max(this.count, this.emitted, i + 1);
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const ao = a * SAMPLE_FLOATS, bo = b * SAMPLE_FLOATS, o = i * SAMPLE_FLOATS;
    let tx = this.data[bo] - this.data[ao], ty = this.data[bo + 1] - this.data[ao + 1];
    const tz = this.data[bo + 2] - this.data[ao + 2];
    let l = Math.hypot(tx, ty, tz);
    if (l < 1e-9) {
      tx = 1;
      ty = 0;
      l = 1;
    }
    tx /= l;
    ty /= l;
    this.data[o + S_TAN] = tx;
    this.data[o + S_TAN + 1] = ty;
    this.data[o + S_TAN + 2] = tz / l;
    // side = tangent x (0,0,1) = (ty, -tx, 0): right of travel
    this.data[o + S_SIDE] = ty;
    this.data[o + S_SIDE + 1] = -tx;
    this.data[o + S_SIDE + 2] = 0;
  }
}

function mixChannels(a: LiveChannels, b: LiveChannels, t: number): LiveChannels {
  const out: LiveChannels = {};
  for (const k of LIVE_CHANNELS) {
    const va = a[k] ?? channelNeutral(k), vb = b[k] ?? channelNeutral(k);
    out[k] = va + (vb - va) * t;
  }
  return out;
}
