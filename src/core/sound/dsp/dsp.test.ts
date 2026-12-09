/**
 * Stroke sound DSP (core/sound/dsp): sources, voice engine, echo and reverb. No NaN, bounded output,
 * silence in -> silence out once the tails die, echo repeats at the delay time, block-size
 * independence, late events.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FX, type SoundEvent, type SoundWave } from './events';
import { Echo } from './effects';
import { SoundEngine } from './engine';

const SR = 8000;

function ev(p: Partial<SoundEvent> = {}): SoundEvent {
  return { time: 0, dur: 0.2, wave: 'sine', freq: 440, rate: 1, offset: 0, gain: 0.5, pan: 0, tone: 1, shape: 0.5, echo: 0, reverb: 0, seed: 7, ...p };
}

function render(e: SoundEngine, seconds: number, block = 128): [Float32Array, Float32Array] {
  const n = Math.round(seconds * e.sampleRate);
  const L = new Float32Array(n), R = new Float32Array(n);
  const bl = new Float32Array(block), br = new Float32Array(block);
  for (let i = 0; i < n; i += block) {
    const m = Math.min(block, n - i);
    e.process(bl, br, m);
    L.set(bl.subarray(0, m), i);
    R.set(br.subarray(0, m), i);
  }
  return [L, R];
}

const peak = (a: Float32Array, from = 0, to = a.length) => {
  let m = 0;
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(a[i]));
  return m;
};

describe('stroke sound DSP', () => {
  it('every source renders finite, bounded, non-silent output', () => {
    const waves: SoundWave[] = ['sine', 'saw', 'noise', 'pluck', 'sample'];
    for (const wave of waves) {
      const e = new SoundEngine({ sampleRate: SR });
      e.setSample('s1', [Float32Array.from({ length: SR }, (_, i) => Math.sin(i * 0.1))], SR);
      e.schedule([ev({ wave, sample: 's1', dur: 0.5, gain: 3, echo: 0.5, reverb: 0.5, tone: 0.4 }), ev({ wave, sample: 's1', time: 0.1, gain: 3, freq: 30 })]);
      const [L, R] = render(e, 1.5);
      for (const ch of [L, R]) for (const v of ch) expect(Number.isFinite(v)).toBe(true);
      expect(peak(L), wave).toBeLessThanOrEqual(1);
      expect(peak(R), wave).toBeLessThanOrEqual(1);
      expect(peak(L), wave).toBeGreaterThan(0.01);
    }
  });

  it('silence in gives silence out; after the tails die the engine is idle and silent', () => {
    const quiet = new SoundEngine({ sampleRate: SR });
    const [q] = render(quiet, 0.5);
    expect(peak(q)).toBe(0);
    expect(quiet.idle).toBe(true);
    const e = new SoundEngine({ sampleRate: SR });
    e.schedule([ev({ echo: 1, reverb: 1, gain: 1 })]);
    render(e, 0.3);
    expect(e.idle).toBe(false);
    const [L, R] = render(e, 30);
    const tail = Math.round(1 * SR);
    expect(peak(L, L.length - tail)).toBeLessThan(1e-4);
    expect(peak(R, R.length - tail)).toBeLessThan(1e-4);
    expect(e.activeVoices).toBe(0);
  });

  it('echo repeats at the delay time, then again with feedback', () => {
    const fx = { ...DEFAULT_FX.echo, time: 0.25, feedback: 0.5, tone: 1, pingPong: false, level: 1 };
    const echo = new Echo(SR, fx);
    const n = SR;
    const inL = new Float32Array(n), inR = new Float32Array(n), outL = new Float32Array(n), outR = new Float32Array(n);
    inL[0] = 1;
    echo.process(inL, inR, outL, outR, n);
    const argmax = (a: Float32Array, from: number, to: number) => {
      let bi = from;
      for (let i = from; i < to; i++) if (Math.abs(a[i]) > Math.abs(a[bi])) bi = i;
      return bi;
    };
    expect(argmax(outL, 0, SR * 0.4)).toBe(SR * 0.25);
    expect(argmax(outL, SR * 0.4, SR * 0.6)).toBe(SR * 0.5);
    expect(Math.abs(outL[SR * 0.5])).toBeLessThan(Math.abs(outL[SR * 0.25]));
    expect(peak(outL, 1, SR * 0.25 - 1)).toBe(0);
  });

  it('the engine sends a grain through the echo: energy comes back one delay later', () => {
    const e = new SoundEngine({ sampleRate: SR, fx: { echo: { time: 0.5, feedback: 0, tone: 1, pingPong: false, level: 1 }, reverb: { size: 0.5, damping: 0.5, width: 1, level: 0 } } });
    e.schedule([ev({ time: 0.1, dur: 0.1, echo: 1 })]);
    const [L] = render(e, 1);
    expect(peak(L, Math.round(0.1 * SR), Math.round(0.2 * SR))).toBeGreaterThan(0.05);
    expect(peak(L, Math.round(0.25 * SR), Math.round(0.58 * SR))).toBeLessThan(1e-6);
    expect(peak(L, Math.round(0.6 * SR), Math.round(0.7 * SR))).toBeGreaterThan(0.05);
  });

  it('output does not depend on the block size or on when events were scheduled', () => {
    const events = [ev({ time: 0.013, wave: 'saw', echo: 0.4, reverb: 0.3 }), ev({ time: 0.2, wave: 'pluck', dur: 0.6, freq: 196 }), ev({ time: 0.31, wave: 'noise', freq: 2000 })];
    const a = new SoundEngine({ sampleRate: SR });
    a.schedule(events);
    const [La] = render(a, 1, 128);
    const b = new SoundEngine({ sampleRate: SR });
    b.schedule([events[2], events[0]]);
    const L1 = render(b, 0.15, 1000)[0];
    b.schedule([events[1]]);
    const L2 = render(b, 0.85, 37)[0];
    const Lb = new Float32Array(La.length);
    Lb.set(L1);
    Lb.set(L2, L1.length);
    for (let i = 0; i < La.length; i++) expect(Lb[i]).toBeCloseTo(La[i], 6);
  });

  it('a late event starts at once; one already over is dropped', () => {
    const e = new SoundEngine({ sampleRate: SR });
    render(e, 0.5);
    e.schedule([ev({ time: 0.45, dur: 0.2 }), ev({ time: 0.1, dur: 0.1 })]);
    expect(e.pendingEvents).toBe(1);
    const [L] = render(e, 0.1);
    expect(peak(L)).toBeGreaterThan(0.01);
  });

  it('above maxVoices the quietest voices give way', () => {
    const e = new SoundEngine({ sampleRate: SR, maxVoices: 4 });
    e.schedule(Array.from({ length: 10 }, (_, i) => ev({ gain: 0.01 * (i + 1), dur: 1 })));
    render(e, 0.05);
    expect(e.activeVoices).toBe(4);
  });

  it('imports nothing outside its own folder (worklet bundling)', () => {
    const dir = new URL('.', import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))) {
      const src = readFileSync(new URL(f, dir), 'utf8');
      for (const m of src.matchAll(/from\s+'([^']+)'/g)) expect(m[1].startsWith('./'), `${f}: ${m[1]}`).toBe(true);
    }
  });
});
