/**
 * SoundEngine: the stroke sound voice / grain engine. Accepts SoundEvents (timeline seconds) and
 * renders stereo blocks. The offline mixdown (engine/sound/mixdown.ts) and live playback (an
 * AudioWorkletProcessor) run this same class, so export and playback sound identical.
 *
 *   const e = new SoundEngine({ sampleRate: 48000, fx });
 *   e.setSample(assetId, channels, sampleRate);      // for 'sample' events (mixed to mono)
 *   e.seek(startSeconds);                            // clock = timeline seconds of the next sample
 *   e.schedule(events);                              // any order, any time; past ones start now
 *   e.process(outL, outR, 128);                      // overwrites outL/outR[0..n), advances clock
 *
 * Clock: an absolute sample counter; an event starts at round(time x sampleRate), so the result is
 * independent of block size and of when the event was scheduled (as long as it arrives in time).
 * An event already late starts at once, its window intact; one later than its length is dropped.
 * Voices are pooled; above `maxVoices` the quietest sounding voice is replaced, or the new event
 * dropped if it is the quietest. Signal path per voice: source -> window -> tone -> pan -> gain ->
 * dry bus + echo send + reverb send; master = soft-clip(master x (dry + echo return + reverb return)).
 *
 * Self-contained: nothing outside src/core/sound/dsp/ may be imported here.
 */
import { completeFx, type SoundEvent, type SoundFxParams } from './events';
import { Echo, Reverb, softClip } from './effects';
import { Voice, type Buses, type SampleData } from './voice';

export interface SoundEngineOptions {
  sampleRate: number;
  fx?: Partial<SoundFxParams>;
  /** Most voices sounding at once (default 1024). */
  maxVoices?: number;
  /** Largest block process() will be asked for (buses grow if a bigger one comes; default 1024). */
  maxBlock?: number;
}

/** Output level under which the engine counts as silent (tail detection). */
export const SILENCE = 1e-5;

export class SoundEngine {
  readonly sampleRate: number;
  readonly maxVoices: number;
  private now = 0;
  private pending: { ev: SoundEvent; start: number }[] = [];
  private pendingSorted = true;
  private voices: Voice[] = [];
  private pool: Voice[] = [];
  private samples = new Map<string, SampleData>();
  private fx: SoundFxParams;
  private echo: Echo;
  private reverb: Reverb;
  private b: Buses;
  /** Samples since the output was last above SILENCE. */
  private quiet = Number.MAX_SAFE_INTEGER;

  constructor(opts: SoundEngineOptions) {
    this.sampleRate = opts.sampleRate;
    this.maxVoices = Math.max(1, opts.maxVoices ?? 1024);
    this.fx = completeFx(opts.fx);
    this.echo = new Echo(this.sampleRate, this.fx.echo);
    this.reverb = new Reverb(this.sampleRate, this.fx.reverb);
    this.b = makeBuses(Math.max(16, opts.maxBlock ?? 1024));
  }

  /** Timeline seconds of the next sample process() produces. */
  get time(): number {
    return this.now / this.sampleRate;
  }

  /** Absolute sample index of the next sample. */
  get position(): number {
    return this.now;
  }

  get activeVoices(): number {
    return this.voices.length;
  }

  get pendingEvents(): number {
    return this.pending.length;
  }

  /** No voices, nothing scheduled, and the effect tails have died away. */
  get idle(): boolean {
    const tail = Math.round((Math.max(0.05, this.fx.echo.time) + 0.1) * this.sampleRate);
    return !this.voices.length && !this.pending.length && this.quiet > tail;
  }

  setFx(fx: Partial<SoundFxParams>): void {
    this.fx = completeFx({ ...this.fx, ...fx, echo: { ...this.fx.echo, ...fx.echo }, reverb: { ...this.fx.reverb, ...fx.reverb } });
    this.echo.setParams(this.fx.echo);
    this.reverb.setParams(this.fx.reverb);
  }

  /** Register samples for 'sample' events (channels are mixed to mono and kept). */
  setSample(id: string, channels: readonly Float32Array[], sampleRate: number): void {
    if (!channels.length) return;
    let data: Float32Array;
    if (channels.length === 1) data = channels[0];
    else {
      const n = channels[0].length;
      data = new Float32Array(n);
      for (const ch of channels) for (let i = 0; i < n; i++) data[i] += ch[i] / channels.length;
    }
    this.samples.set(id, { sampleRate, data });
  }

  removeSample(id: string): void {
    this.samples.delete(id);
  }

  hasSample(id: string): boolean {
    return this.samples.has(id);
  }

  /**
   * Move the clock to `seconds` (timeline). Drops scheduled events and sounding voices; with
   * `keepTails` the echo / reverb keep ringing, else they are cleared too.
   */
  seek(seconds: number, keepTails = false): void {
    this.now = Math.round(seconds * this.sampleRate);
    this.pending.length = 0;
    for (const v of this.voices) this.pool.push(v);
    this.voices.length = 0;
    if (!keepTails) {
      this.echo.reset();
      this.reverb.reset();
      this.quiet = Number.MAX_SAFE_INTEGER;
    }
  }

  /** Stop everything (voices, schedule, tails); the clock stays. */
  reset(): void {
    this.seek(this.time);
  }

  /** Add events (any order). Events entirely in the past are dropped. */
  schedule(events: readonly SoundEvent[]): void {
    for (const ev of events) {
      if (!(ev.dur > 0) || !(ev.gain > 0) || !Number.isFinite(ev.time)) continue;
      const start = Math.round(ev.time * this.sampleRate);
      if (start + ev.dur * this.sampleRate <= this.now) continue;
      const last = this.pending[this.pending.length - 1];
      if (last && last.start > start) this.pendingSorted = false;
      this.pending.push({ ev, start });
    }
  }

  /** Drop scheduled (not yet started) events, e.g. before re-sending a corrected schedule. */
  clearScheduled(fromSeconds = -Infinity): void {
    const from = fromSeconds * this.sampleRate;
    this.pending = this.pending.filter((p) => p.start < from);
  }

  /** Render n samples (default outL.length) into outL / outR (overwritten) and advance the clock. */
  process(outL: Float32Array, outR: Float32Array, n = outL.length): void {
    let done = 0;
    while (done < n) {
      const m = Math.min(n - done, this.b.dryL.length);
      this.block(outL, outR, done, m);
      done += m;
    }
  }

  private block(outL: Float32Array, outR: Float32Array, at: number, n: number): void {
    const b = this.b;
    b.dryL.fill(0, 0, n);
    b.dryR.fill(0, 0, n);
    b.echoL.fill(0, 0, n);
    b.echoR.fill(0, 0, n);
    b.revL.fill(0, 0, n);
    b.revR.fill(0, 0, n);
    const end = this.now + n;
    this.startDue(end);
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      const from = Math.max(0, v.start + v.pos - this.now);
      if (from < n) v.render(b, from, n);
      if (v.done) {
        this.pool.push(v);
        this.voices[i] = this.voices[this.voices.length - 1];
        this.voices.pop();
        i--;
      }
    }
    // effects add their returns into the dry bus
    this.echo.process(b.echoL, b.echoR, b.dryL, b.dryR, n);
    this.reverb.process(b.revL, b.revR, b.dryL, b.dryR, n);
    const g = Math.max(0, this.fx.master);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      const l = softClip(b.dryL[i] * g), r = softClip(b.dryR[i] * g);
      outL[at + i] = l;
      outR[at + i] = r;
      const a = Math.abs(l) + Math.abs(r);
      if (a > peak) peak = a;
    }
    peak = Math.max(peak, this.echo.peak, this.reverb.peak);
    this.quiet = peak < SILENCE ? Math.min(Number.MAX_SAFE_INTEGER, this.quiet + n) : 0;
    this.now = end;
  }

  /** Start every scheduled event whose first sample is before `end`. */
  private startDue(end: number): void {
    if (!this.pending.length) return;
    if (!this.pendingSorted) {
      this.pending.sort((a, b) => a.start - b.start);
      this.pendingSorted = true;
    }
    let k = 0;
    const p = this.pending;
    while (k < p.length && p[k].start < end) {
      const { ev, start } = p[k++];
      let s = start;
      if (s < this.now) {
        // late: start now unless it would already be over
        if (s + ev.dur * this.sampleRate <= this.now) continue;
        s = this.now;
      }
      this.startVoice(ev, s);
    }
    if (k) p.splice(0, k);
  }

  private startVoice(ev: SoundEvent, start: number): void {
    if (this.voices.length >= this.maxVoices) {
      let qi = 0;
      for (let i = 1; i < this.voices.length; i++) if (this.voices[i].gain < this.voices[qi].gain) qi = i;
      if (this.voices[qi].gain >= ev.gain) return;
      this.pool.push(this.voices[qi]);
      this.voices[qi] = this.voices[this.voices.length - 1];
      this.voices.pop();
    }
    const v = this.pool.pop() ?? new Voice();
    const sample = ev.wave === 'sample' && ev.sample ? this.samples.get(ev.sample) ?? null : null;
    if (v.init(ev, start, this.sampleRate, sample)) this.voices.push(v);
    else this.pool.push(v);
  }
}

function makeBuses(n: number): Buses {
  const f = () => new Float32Array(n);
  return { dryL: f(), dryR: f(), echoL: f(), echoR: f(), revL: f(), revR: f() };
}
