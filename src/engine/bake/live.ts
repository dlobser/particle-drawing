/**
 * Live-stroke fast path. While the pen is down, raw points are resampled incrementally at a fixed
 * spacing and appended to a growing sample array. Only the tail changes per pen event, so the engine
 * uploads just that range instead of re-baking anything.
 *
 * Append-only (spec "brush": the live stroke must not move while the pen is down):
 *  - samples sit exactly at arc = i x spacing, so the engine's mapping s -> sample index
 *    (s / length x (count - 1), common.wgsl sampleAt) is exact and never changes for drawn length;
 *  - there is no provisional tip sample at the raw pen position (its variable gap made every dot of the
 *    stroke shift as the pen moved, and its tangent over a tiny gap pointed anywhere, which drew a short
 *    straight line out of the tip). The drawn stroke ends at most one spacing behind the pen; the brush
 *    passes a spacing of about one canvas pixel, so the gap is not visible;
 *  - tangents are central differences over +-k samples; only the last k samples are provisional.
 * Frames assume the surface-local plane (normal +Z), which is where every live stroke is drawn.
 */
import { channelNeutral } from '../../core/channels';
import type { Vec3 } from '../../curves/vec3';
import { writeChannels } from './bakeStroke';
import { SAMPLE_FLOATS, SAMPLE_SPACING, S_NORMAL, S_POS, S_SCATTER, S_SIDE, S_TAN } from './layout';

export type LiveChannels = Record<string, number>;

const LIVE_CHANNELS = ['width', 'opacity', 'scatter', 'profileMix', 'hue', 'saturation', 'brightness', 'dotSize', 'density', 'jitter'];

/** Smallest / largest live sample spacing (surface units) relative to the bake spacing. */
export const LIVE_SPACING_MIN = SAMPLE_SPACING / 16;

export class LiveStrokeBuilder {
  data = new Float32Array(256 * SAMPLE_FLOATS);
  private lastPoint?: Vec3;
  private lastCh?: LiveChannels;
  /** Arc length of the raw polyline up to lastPoint. */
  private rawArc = 0;
  /** Arc of the next sample to emit (= count x spacing). */
  private nextArc = 0;
  /** Samples whose tangents look this many samples back and ahead. */
  readonly k: number;
  /** Samples written (all fixed: positions never change once written). */
  count = 0;
  readonly spacing: number;

  /**
   * @param spacing sample spacing in surface units (clamped to [SAMPLE_SPACING/16, SAMPLE_SPACING])
   * @param tangentWindow half-width of the tangent difference in surface units (default 2 x spacing, at least 1 sample)
   */
  /** Surface units per brush unit (stroke.unitScale): converts the scatter channel like the committed bake. */
  unitScale = 1;

  constructor(public color: readonly number[], spacing = SAMPLE_SPACING, tangentWindow?: number) {
    this.spacing = Math.min(SAMPLE_SPACING, Math.max(LIVE_SPACING_MIN, Number.isFinite(spacing) && spacing > 0 ? spacing : SAMPLE_SPACING));
    this.k = Math.max(1, Math.min(16, Math.round((tangentWindow ?? 2 * this.spacing) / this.spacing)));
  }

  /** Arc length covered by the samples (exactly (count - 1) x spacing). */
  get length(): number {
    return Math.max(0, this.count - 1) * this.spacing;
  }

  /** Append a pen point (surface-local). Returns the first sample index whose data changed. */
  push(p: Vec3, ch: LiveChannels): number {
    const before = this.count;
    if (!this.lastPoint) {
      this.emit(p, ch, 0);
      this.lastPoint = [p[0], p[1], p[2]];
      this.lastCh = ch;
      this.nextArc = this.spacing;
      return 0;
    }
    const a = this.lastPoint, ca = this.lastCh!;
    const seg = Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
    if (seg < 1e-9) {
      this.lastCh = ch;
      return this.count;
    }
    const arcB = this.rawArc + seg;
    while (this.nextArc <= arcB) {
      const t = (this.nextArc - this.rawArc) / seg;
      const q: Vec3 = [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t, a[2] + (p[2] - a[2]) * t];
      this.emit(q, mixChannels(ca, ch, t), this.nextArc);
      this.nextArc += this.spacing;
    }
    this.rawArc = arcB;
    this.lastPoint = [p[0], p[1], p[2]];
    this.lastCh = ch;
    if (this.count === before) return this.count;
    // tangents of the last k samples before this push looked ahead to samples that now exist
    const from = Math.max(0, before - this.k);
    for (let i = from; i < this.count; i++) this.updateTangent(i);
    return from;
  }

  private ensure(samples: number) {
    if (samples * SAMPLE_FLOATS <= this.data.length) return;
    const next = new Float32Array(Math.max(samples, (this.data.length / SAMPLE_FLOATS) * 2) * SAMPLE_FLOATS);
    next.set(this.data);
    this.data = next;
  }

  private emit(p: Vec3, ch: LiveChannels, arc: number) {
    this.ensure(this.count + 1);
    const o = this.count * SAMPLE_FLOATS;
    this.data[o + S_POS] = p[0];
    this.data[o + S_POS + 1] = p[1];
    this.data[o + S_POS + 2] = p[2];
    this.data[o + S_NORMAL] = 0;
    this.data[o + S_NORMAL + 1] = 0;
    this.data[o + S_NORMAL + 2] = 1;
    writeChannels(this.data, o, { read: (id) => ch[id] ?? channelNeutral(id) }, 0, this.color, arc);
    this.data[o + S_SCATTER] *= this.unitScale;
    this.count++;
    if (this.count === 1) this.updateTangent(0);
  }

  /** Central difference over +-k samples (one-sided at the ends). */
  private updateTangent(i: number) {
    const a = Math.max(0, i - this.k), b = Math.min(this.count - 1, i + this.k);
    const ao = a * SAMPLE_FLOATS, bo = b * SAMPLE_FLOATS, o = i * SAMPLE_FLOATS;
    let tx = this.data[bo] - this.data[ao], ty = this.data[bo + 1] - this.data[ao + 1];
    let tz = this.data[bo + 2] - this.data[ao + 2];
    let l = Math.hypot(tx, ty, tz);
    if (l < 1e-9) {
      // a single sample: keep the previous direction (or +X)
      const po = Math.max(0, i - 1) * SAMPLE_FLOATS;
      tx = i > 0 ? this.data[po + S_TAN] : 1;
      ty = i > 0 ? this.data[po + S_TAN + 1] : 0;
      tz = i > 0 ? this.data[po + S_TAN + 2] : 0;
      l = Math.hypot(tx, ty, tz) || 1;
    }
    tx /= l;
    ty /= l;
    tz /= l;
    this.data[o + S_TAN] = tx;
    this.data[o + S_TAN + 1] = ty;
    this.data[o + S_TAN + 2] = tz;
    // side = tangent x (0,0,1) = (ty, -tx, 0): right of travel
    const sl = Math.hypot(tx, ty) || 1;
    this.data[o + S_SIDE] = ty / sl;
    this.data[o + S_SIDE + 1] = -tx / sl;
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
