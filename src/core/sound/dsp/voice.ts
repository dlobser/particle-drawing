/**
 * One sounding event (a grain or a pluck) and the built-in sources. A Voice is reusable (the engine
 * pools them) and renders straight into the engine's three buses (dry, echo send, reverb send).
 *
 * Sources:
 *   sine, saw   oscillator; the phase comes from the absolute start sample (freq x t), so
 *               overlapping grains of one pitch add up coherently into a steady tone. Saw is polyBLEP.
 *   noise       seeded white noise through a band-pass at `freq` (state-variable filter, Q 1.5).
 *   pluck       Karplus-Strong string: a seeded noise burst (darker with low tone) in a delay line of
 *               one period, averaged each pass; rings for `dur` seconds (-60 dB at the end).
 *   sample      a registered sample read from `offset` at `rate` (linear interpolation, mono).
 * Then: grain window (raised-cosine fades of `shape` x length; plucks: 2 ms in, 20 ms out), a
 * one-pole low-pass from `tone`, equal-power pan, gain, sends.
 *
 * Self-contained: nothing outside src/core/sound/dsp/ may be imported here.
 */
import type { SoundEvent } from './events';
import { Rng } from './rand';

/** A registered sample, mixed to mono. */
export interface SampleData {
  sampleRate: number;
  data: Float32Array;
}

/** The buses a voice writes into (one block each). */
export interface Buses {
  dryL: Float32Array;
  dryR: Float32Array;
  echoL: Float32Array;
  echoR: Float32Array;
  revL: Float32Array;
  revR: Float32Array;
}

const TAU = 2 * Math.PI;

/** Low-pass cutoff of `tone` 0..1 (120 Hz .. ~22 kHz, exponential). */
export const toneCutoff = (tone: number): number => 120 * Math.pow(2, Math.min(1, Math.max(0, tone)) * 7.5);

export class Voice {
  /** Absolute sample index of the first sample. */
  start = 0;
  /** Length in samples. */
  length = 0;
  /** Samples already rendered. */
  pos = 0;
  /** Linear gain (for "drop the quietest" decisions). */
  gain = 0;
  done = true;

  private wave: SoundEvent['wave'] = 'sine';
  private gL = 0;
  private gR = 0;
  private sendE = 0;
  private sendR = 0;
  private fade = 1;
  private fadeOut = 1;
  // oscillator
  private phase = 0;
  private dphase = 0;
  // low-pass
  private lp = 0;
  private lpK = 1;
  private lpOn = false;
  // noise + band-pass
  private rng = new Rng(1);
  private ic1 = 0;
  private ic2 = 0;
  private svfG = 0;
  private svfK = 0;
  // pluck
  private ks: Float32Array | null = null;
  private ksLen = 0;
  private ksIdx = 0;
  private ksGain = 0.996;
  // sample
  private smp: SampleData | null = null;
  private read = 0;
  private readInc = 1;

  /** Prepare for an event starting at absolute sample `start`. Returns false if it cannot sound. */
  init(ev: SoundEvent, start: number, sr: number, sample: SampleData | null): boolean {
    this.wave = ev.wave;
    this.start = start;
    this.pos = 0;
    this.length = Math.max(1, Math.round(Math.max(0, ev.dur) * sr));
    const g = Number.isFinite(ev.gain) ? Math.max(0, ev.gain) : 0;
    this.gain = g;
    const pan = Math.min(1, Math.max(-1, Number.isFinite(ev.pan) ? ev.pan : 0));
    const a = ((pan + 1) * Math.PI) / 4;
    this.gL = Math.cos(a) * g;
    this.gR = Math.sin(a) * g;
    this.sendE = clamp01(ev.echo);
    this.sendR = clamp01(ev.reverb);
    const freq = Math.min(sr * 0.45, Math.max(10, Number.isFinite(ev.freq) ? ev.freq : 220));
    if (ev.wave === 'pluck') {
      this.fade = Math.max(1, Math.round(0.002 * sr));
      this.fadeOut = Math.max(1, Math.min(this.length >> 1, Math.round(0.02 * sr)));
    } else {
      const f = Math.max(1, Math.round(this.length * Math.min(0.5, Math.max(0.001, Number.isFinite(ev.shape) ? ev.shape : 0.5))));
      this.fade = f;
      this.fadeOut = f;
    }
    const cutoff = toneCutoff(ev.tone);
    this.lpOn = cutoff < sr * 0.45 && ev.tone < 0.999;
    this.lpK = 1 - Math.exp((-TAU * Math.min(cutoff, sr * 0.45)) / sr);
    this.lp = 0;
    this.rng = new Rng(ev.seed >>> 0);
    this.smp = null;
    switch (ev.wave) {
      case 'sine':
      case 'saw': {
        this.dphase = freq / sr;
        // absolute phase: coherent overlaps (freq x start time, wrapped, in doubles)
        const p = freq * (start / sr);
        this.phase = p - Math.floor(p);
        break;
      }
      case 'noise': {
        const g2 = Math.tan((Math.PI * freq) / sr);
        this.svfG = g2;
        this.svfK = 1 / 1.5;
        this.ic1 = this.ic2 = 0;
        break;
      }
      case 'pluck': {
        const n = Math.max(2, Math.round(sr / freq - 0.5));
        if (!this.ks || this.ks.length < n) this.ks = new Float32Array(Math.max(n, 64));
        this.ksLen = n;
        this.ksIdx = 0;
        // excitation: noise burst, smoothed more for darker tones
        const smooth = 1 - clamp01(ev.tone) * 0.9;
        let y = 0;
        for (let i = 0; i < n; i++) {
          const x = this.rng.signed();
          y += (x - y) * (1 - smooth * 0.95);
          this.ks[i] = y;
        }
        // remove DC of the burst
        let m = 0;
        for (let i = 0; i < n; i++) m += this.ks[i];
        m /= n;
        for (let i = 0; i < n; i++) this.ks[i] -= m;
        // loop gain per period so the string is at -60 dB after `dur`
        const periods = Math.max(1, (freq * this.length) / sr);
        this.ksGain = Math.pow(0.001, 1 / periods);
        this.lpOn = false; // the string has its own damping
        break;
      }
      case 'sample': {
        if (!sample || !sample.data.length) {
          this.done = true;
          return false;
        }
        this.smp = sample;
        this.read = Math.max(0, ev.offset) * sample.sampleRate;
        this.readInc = (Number.isFinite(ev.rate) && ev.rate > 0 ? ev.rate : 1) * (sample.sampleRate / sr);
        break;
      }
    }
    this.done = this.gain <= 0;
    return !this.done;
  }

  /** Render into buses[from, to) (block-relative). Marks `done` when finished. */
  render(b: Buses, from: number, to: number): void {
    const len = this.length, fadeIn = this.fade, fadeOut = this.fadeOut;
    const gL = this.gL, gR = this.gR, eS = this.sendE, rS = this.sendR;
    let pos = this.pos;
    for (let i = from; i < to; i++, pos++) {
      if (pos >= len) {
        this.done = true;
        break;
      }
      let x = this.next();
      if (this.lpOn) {
        this.lp += (x - this.lp) * this.lpK;
        x = this.lp;
      }
      let w = 1;
      if (pos < fadeIn) w = 0.5 - 0.5 * Math.cos((Math.PI * pos) / fadeIn);
      const left = len - pos;
      if (left < fadeOut) w *= 0.5 - 0.5 * Math.cos((Math.PI * left) / fadeOut);
      x *= w;
      const l = x * gL, r = x * gR;
      b.dryL[i] += l;
      b.dryR[i] += r;
      if (eS > 0) {
        b.echoL[i] += l * eS;
        b.echoR[i] += r * eS;
      }
      if (rS > 0) {
        b.revL[i] += l * rS;
        b.revR[i] += r * rS;
      }
    }
    this.pos = pos;
    if (pos >= len) this.done = true;
  }

  private next(): number {
    switch (this.wave) {
      case 'sine': {
        const v = Math.sin(TAU * this.phase);
        this.phase += this.dphase;
        if (this.phase >= 1) this.phase -= 1;
        return v;
      }
      case 'saw': {
        const t = this.phase, dt = this.dphase;
        let v = 2 * t - 1;
        v -= polyBlep(t, dt);
        this.phase += dt;
        if (this.phase >= 1) this.phase -= 1;
        return v * 0.6;
      }
      case 'noise': {
        const x = this.rng.signed();
        // TPT state-variable band-pass
        const g = this.svfG, k = this.svfK;
        const a1 = 1 / (1 + g * (g + k));
        const v1 = a1 * (this.ic1 + g * (x - this.ic2));
        const v2 = this.ic2 + g * v1;
        this.ic1 = 2 * v1 - this.ic1;
        this.ic2 = 2 * v2 - this.ic2;
        return v1 * 1.6;
      }
      case 'pluck': {
        const ks = this.ks!, n = this.ksLen, i = this.ksIdx;
        const j = i + 1 < n ? i + 1 : 0;
        const y = ks[i];
        let nv = 0.5 * (y + ks[j]) * this.ksGain;
        if (nv < 1e-20 && nv > -1e-20) nv = 0;
        ks[i] = nv;
        this.ksIdx = j;
        return y * 1.4;
      }
      case 'sample': {
        const d = this.smp!.data;
        const x = this.read;
        this.read += this.readInc;
        const i = Math.floor(x);
        if (i < 0 || i >= d.length) return 0;
        const f = x - i;
        return d[i] + (i + 1 < d.length ? (d[i + 1] - d[i]) * f : 0);
      }
    }
    return 0;
  }
}

function polyBlep(t: number, dt: number): number {
  if (dt <= 0) return 0;
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
