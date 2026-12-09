/** Stroke sound playback scheduling maths (protocol.ts): lookahead, range end / loop wrap, resend, clocks. */
import { describe, expect, it } from 'vitest';
import { canvasToFrameNdc, fitScale } from '../../engine/camera';
import { SoundEngine } from '../../core/sound/dsp/engine';
import type { SoundEvent } from '../../core/sound/dsp/events';
import { canvasToFramePx, EngineClock, FrameScheduler, penTime, playbackLookahead } from './protocol';

describe('FrameScheduler', () => {
  it('posts each frame once, a lookahead ahead of the clock', () => {
    const s = new FrameScheduler();
    s.start(10, 1000, 24);
    const posted: number[] = [];
    const la = playbackLookahead(24);
    expect(la).toBeGreaterThanOrEqual(2 / 24);
    for (let t = 10 / 24; t < 20 / 24; t += 1 / 60) {
      const r = s.due(t, la);
      if (r) for (let f = r[0]; f <= r[1]; f++) posted.push(f);
      // everything up to the lookahead horizon has been posted
      expect(s.next).toBeGreaterThan(Math.floor((t + la) * 24));
    }
    expect(posted[0]).toBe(10);
    expect(posted).toEqual([...new Set(posted)]);
    expect(posted).toEqual(posted.slice().sort((a, b) => a - b));
    expect(posted[posted.length - 1] - posted[0] + 1).toBe(posted.length);
  });

  it('never posts past the range end; a loop wrap starts again at the range start', () => {
    const s = new FrameScheduler();
    s.start(0, 23, 24);
    const r = s.due(0.95, 0.2);
    expect(r).toEqual([0, 23]);
    expect(s.due(2, 0.2)).toBeNull();
    // wrap (playback.ts calls strokeSoundPlayFrom(lo, hi, true) -> start again)
    s.start(0, 23, 24);
    expect(s.due(0, 0.2)).toEqual([0, 4]);
  });

  it('rewinds to the first frame not yet started after a document change', () => {
    const s = new FrameScheduler();
    s.start(0, 100, 24);
    s.due(0, 0.5); // posted 0..12
    const from = s.rewind(3.5 / 24); // frame 3 is playing: resend from 4
    expect(from).toBeCloseTo(4 / 24);
    expect(s.next).toBe(4);
    expect(s.due(3.5 / 24, 0.5)![0]).toBe(4);
    // nothing posted ahead: nothing to clear
    const t = new FrameScheduler();
    t.start(5, 100, 24);
    expect(t.rewind(5 / 24)).toBeNull();
  });
});

describe('clocks', () => {
  it('maps AudioContext time to engine (timeline) time through the last seek', () => {
    const c = new EngineClock();
    expect(c.engineTime(3)).toBe(3);
    const m = c.seek(10, 2.5, false);
    expect(m).toEqual({ t: 'seek', time: 10, ctxTime: 2.5, keepTails: false });
    expect(c.engineTime(3)).toBeCloseTo(10.5);
  });

  it('pen timestamps map onto the engine clock from the pen-down anchor, never before it', () => {
    expect(penTime(5, 1000, 1250)).toBeCloseTo(5.25);
    expect(penTime(5, 1000, 990)).toBe(5);
  });

  it('a seek applied in a later block keeps sound aligned with the context clock (worklet maths)', () => {
    // worklet: engine.seek(time + (currentTime - ctxTime)); the event at timeline 10 s plays at ctx 2.5 s
    const sr = 48000;
    const e = new SoundEngine({ sampleRate: sr });
    const ctxTime = 2.5, blockCtx = 2.5 + 384 / sr; // applied three blocks late
    e.seek(10 + (blockCtx - ctxTime));
    expect(e.position).toBe(10 * sr + 384);
    const ev: SoundEvent = { time: 10.01, dur: 0.05, wave: 'sine', freq: 440, rate: 1, offset: 0, gain: 0.5, pan: 0, tone: 1, shape: 0.2, echo: 0, reverb: 0, seed: 1 };
    e.schedule([ev]);
    const L = new Float32Array(128), R = new Float32Array(128);
    let first = -1;
    for (let b = 0; b < 20 && first < 0; b++) {
      const at = e.position;
      e.process(L, R, 128);
      for (let i = 0; i < 128; i++) if (L[i] !== 0) {
        first = at + i;
        break;
      }
    }
    expect(Math.abs(first - Math.round(10.01 * sr))).toBeLessThanOrEqual(1);
  });
});

describe('canvasToFramePx', () => {
  it('matches engine/camera canvasToFrameNdc', () => {
    const size = { frameW: 1920, frameH: 1080, canvasW: 1300, canvasH: 900 };
    const views = [
      { panX: 0, panY: 0, zoom: 1, rotation: 0, flip: false },
      { panX: 40, panY: -25, zoom: 2.3, rotation: 0.4, flip: true },
    ];
    const out = { x: 0, y: 0 };
    for (const v of views) {
      for (const [px, py] of [[650, 450], [100, 30], [1200, 870]]) {
        const [nx, ny] = canvasToFrameNdc(px, py, v, size);
        canvasToFramePx(px, py, v, size, fitScale(size), out);
        expect(out.x).toBeCloseTo(((nx + 1) / 2) * size.frameW, 6);
        expect(out.y).toBeCloseTo(((1 - ny) / 2) * size.frameH, 6);
      }
    }
  });
});
