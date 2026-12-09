/**
 * Master effects of the stroke sound bus, as block processors (no allocation while processing):
 *
 *   Echo     stereo delay with feedback; a one-pole low-pass in the loop darkens each repeat
 *            (`tone`); ping-pong sends the mono sum into the left line and crosses the feedback.
 *   Reverb   Freeverb (Jezar's public-domain design): 8 parallel low-pass-feedback combs and 4
 *            series all-passes per channel, right channel tunings + 23 samples, scaled to the rate.
 *
 * Both take a send buffer pair and ADD their wet return (times `level`) into an output pair.
 * Values below 1e-20 are flushed to 0 so silent tails cost nothing and denormals never appear.
 *
 * Self-contained: nothing outside src/core/sound/dsp/ may be imported here.
 */
import type { EchoParams, ReverbParams } from './events';

const flush = (v: number) => (v < 1e-20 && v > -1e-20 ? 0 : v);

export class Echo {
  private bufL: Float32Array;
  private bufR: Float32Array;
  private w = 0;
  private lpL = 0;
  private lpR = 0;
  private p: EchoParams;
  /** Largest absolute value written last block (tail detection). */
  peak = 0;

  constructor(private sr: number, params: EchoParams, maxSeconds = 2.5) {
    const n = Math.max(2, Math.ceil(maxSeconds * sr) + 1);
    this.bufL = new Float32Array(n);
    this.bufR = new Float32Array(n);
    this.p = { ...params };
  }

  setParams(p: EchoParams): void {
    this.p = { ...p };
  }

  reset(): void {
    this.bufL.fill(0);
    this.bufR.fill(0);
    this.lpL = this.lpR = 0;
    this.peak = 0;
  }

  /** Delay `inL/inR[0..n)` and add the return into `outL/outR`. */
  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number): void {
    const size = this.bufL.length;
    const d = Math.min(size - 1, Math.max(1, Math.round(Math.max(0.001, this.p.time) * this.sr)));
    const fb = Math.min(0.95, Math.max(0, this.p.feedback));
    const lev = Math.max(0, this.p.level);
    const cutoff = 200 * Math.pow(2, Math.min(1, Math.max(0, this.p.tone)) * 6.7);
    const k = 1 - Math.exp((-2 * Math.PI * Math.min(cutoff, this.sr * 0.45)) / this.sr);
    const ping = this.p.pingPong;
    const bL = this.bufL, bR = this.bufR;
    let w = this.w, lpL = this.lpL, lpR = this.lpR, peak = 0;
    for (let i = 0; i < n; i++) {
      let r = w - d;
      if (r < 0) r += size;
      const dl = bL[r], dr = bR[r];
      lpL += (dl - lpL) * k;
      lpR += (dr - lpR) * k;
      lpL = flush(lpL);
      lpR = flush(lpR);
      if (ping) {
        bL[w] = flush(0.5 * (inL[i] + inR[i]) + fb * lpR);
        bR[w] = flush(fb * lpL);
      } else {
        bL[w] = flush(inL[i] + fb * lpL);
        bR[w] = flush(inR[i] + fb * lpR);
      }
      outL[i] += dl * lev;
      outR[i] += dr * lev;
      const a = Math.abs(dl) + Math.abs(dr) + Math.abs(bL[w]) + Math.abs(bR[w]);
      if (a > peak) peak = a;
      if (++w >= size) w = 0;
    }
    this.w = w;
    this.lpL = lpL;
    this.lpR = lpR;
    this.peak = peak;
  }
}

class Comb {
  private buf: Float32Array;
  private i = 0;
  private store = 0;
  constructor(n: number) {
    this.buf = new Float32Array(Math.max(1, n));
  }
  reset() {
    this.buf.fill(0);
    this.store = 0;
  }
  tick(x: number, feedback: number, damp: number): number {
    const y = this.buf[this.i];
    this.store = flush(y * (1 - damp) + this.store * damp);
    this.buf[this.i] = flush(x + this.store * feedback);
    if (++this.i >= this.buf.length) this.i = 0;
    return y;
  }
}

class Allpass {
  private buf: Float32Array;
  private i = 0;
  constructor(n: number) {
    this.buf = new Float32Array(Math.max(1, n));
  }
  reset() {
    this.buf.fill(0);
  }
  tick(x: number): number {
    const b = this.buf[this.i];
    this.buf[this.i] = flush(x + b * 0.5);
    if (++this.i >= this.buf.length) this.i = 0;
    return b - x;
  }
}

const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];
const SPREAD = 23;

export class Reverb {
  private cL: Comb[];
  private cR: Comb[];
  private aL: Allpass[];
  private aR: Allpass[];
  private p: ReverbParams;
  /** Largest absolute value written last block (tail detection). */
  peak = 0;

  constructor(sr: number, params: ReverbParams) {
    const k = sr / 44100;
    this.cL = COMBS.map((n) => new Comb(Math.round(n * k)));
    this.cR = COMBS.map((n) => new Comb(Math.round((n + SPREAD) * k)));
    this.aL = ALLPASSES.map((n) => new Allpass(Math.round(n * k)));
    this.aR = ALLPASSES.map((n) => new Allpass(Math.round((n + SPREAD) * k)));
    this.p = { ...params };
  }

  setParams(p: ReverbParams): void {
    this.p = { ...p };
  }

  reset(): void {
    for (const c of [...this.cL, ...this.cR]) c.reset();
    for (const a of [...this.aL, ...this.aR]) a.reset();
    this.peak = 0;
  }

  /** Reverberate `inL/inR[0..n)` and add the wet return into `outL/outR`. */
  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number): void {
    const size = Math.min(1, Math.max(0, this.p.size));
    const feedback = size * 0.28 + 0.7;
    const damp = Math.min(1, Math.max(0, this.p.damping)) * 0.4;
    const width = Math.min(1, Math.max(0, this.p.width));
    const lev = Math.max(0, this.p.level) * 3; // Freeverb's wet scale
    const wet1 = lev * (width / 2 + 0.5), wet2 = lev * ((1 - width) / 2);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      const x = (inL[i] + inR[i]) * 0.015;
      let l = 0, r = 0;
      for (let c = 0; c < 8; c++) {
        l += this.cL[c].tick(x, feedback, damp);
        r += this.cR[c].tick(x, feedback, damp);
      }
      for (let a = 0; a < 4; a++) {
        l = this.aL[a].tick(l);
        r = this.aR[a].tick(r);
      }
      const oL = l * wet1 + r * wet2, oR = r * wet1 + l * wet2;
      outL[i] += oL;
      outR[i] += oR;
      const m = Math.abs(oL) + Math.abs(oR);
      if (m > peak) peak = m;
    }
    this.peak = peak;
  }
}

/** Soft limiter: linear below 0.8, then a smooth knee towards 1 (never exceeds 1). */
export function softClip(x: number): number {
  const a = Math.abs(x);
  if (a <= 0.8) return x;
  const y = 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2);
  return x < 0 ? -y : y;
}
