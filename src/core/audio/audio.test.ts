import { describe, expect, it } from 'vitest';
import { createDocument } from '../defaults';
import { SETTINGS_ID } from '../types';
import {
  brushAudioValue, clipEnvelope, clipsOf, decodeWav16, duplicateClip, encodeWav16, normalizeTrack, renderAudioMix, setDecodedAudio, setFade,
  signalAt, signalFrames, slipClip, snapFrame, splitClip, trimClip, processSignal, type AudioClip, type AudioTrackData, type Pcm,
} from './index';

const clip = (f: Partial<AudioClip> = {}): AudioClip => ({ id: 'c1', asset: 'snd', start: 10, in: 0, length: 2, gain: 1, ...f });

/** 4 s at 8 kHz: a 60 Hz kick burst (decaying) every 0.5 s, quiet hiss elsewhere. */
function beatPcm(): Pcm {
  const sr = 8000, n = sr * 4;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const tb = t % 0.5;
    x[i] = Math.exp(-tb * 18) * Math.sin(2 * Math.PI * 60 * tb) * 0.9 + Math.sin(i * 1.7) * 0.01;
  }
  return { sampleRate: sr, channels: [x] };
}

function docWithBeats() {
  const doc = createDocument({ fps: 24, frames: 120 });
  setDecodedAudio('snd_beats', beatPcm());
  const track: AudioTrackData = { id: 'au1', name: 'drums', volume: 1, clips: [{ id: 'k1', asset: 'snd_beats', start: 0, in: 0, length: 4, gain: 1 }] };
  doc.settings.audio = [track];
  return { doc, track };
}

describe('audio clips', () => {
  it('reads legacy tracks as one clip and normalises them', () => {
    const t: AudioTrackData = { id: 'a', name: 'x', volume: 1, asset: 'snd', offset: 5 };
    expect(clipsOf(t, () => 3)).toMatchObject([{ asset: 'snd', start: 5, in: 0, length: 3 }]);
    const n = normalizeTrack(t, () => 3);
    expect(n.asset).toBeUndefined();
    expect(n.clips).toHaveLength(1);
    expect(n.clips![0].length).toBe(3);
  });
  it('trims either end without moving the sound', () => {
    const c = clip();
    const a = trimClip(c, 'start', 22, 24, 5); // half a second later
    expect(a.start).toBeCloseTo(22);
    expect(a.in).toBeCloseTo(0.5);
    expect(a.length).toBeCloseTo(1.5);
    expect(trimClip(c, 'start', 0, 24, 5).in).toBe(0); // cannot reveal before the source start
    const b = trimClip(c, 'end', 200, 24, 3);
    expect(b.length).toBeCloseTo(3); // capped by the source
  });
  it('splits, slips, duplicates and fades', () => {
    const [a, b] = splitClip(clip(), 34, 24)!;
    expect(a.length).toBeCloseTo(1);
    expect(b.start).toBe(34);
    expect(b.in).toBeCloseTo(1);
    expect(splitClip(clip(), 5, 24)).toBeNull();
    expect(slipClip(clip(), 10, 3).in).toBeCloseTo(1);
    expect(slipClip(clip(), -10, 3).in).toBe(0);
    expect(duplicateClip(clip(), 24).start).toBe(58);
    const f = setFade(setFade(clip(), 'in', 1.5), 'out', 1);
    expect(f.fadeIn).toBe(1.5);
    expect(f.fadeOut).toBeCloseTo(0.5);
    expect(clipEnvelope(f, 0.75)).toBeCloseTo(0.5);
    expect(clipEnvelope(f, 1.75)).toBeCloseTo(0.5);
    expect(clipEnvelope(f, 3)).toBe(0);
  });
  it('snaps to candidates within tolerance', () => {
    expect(snapFrame(10.4, [12], 1)).toBe(10);
    expect(snapFrame(11.4, [12], 1)).toBe(12);
  });
});

describe('audio mixdown', () => {
  it('mixes clips with gain, fades and keyed track volume', () => {
    const doc = createDocument({ fps: 10, frames: 40 });
    const ones = new Float32Array(1000).fill(0.5);
    setDecodedAudio('snd_one', { sampleRate: 100, channels: [ones] });
    doc.settings.audio = [{ id: 'au', name: 'a', volume: 1, clips: [{ id: 'k', asset: 'snd_one', start: 10, in: 0, length: 2, gain: 2 }] }];
    const m = renderAudioMix(doc, { first: 0, last: 39 }, { sampleRate: 100 })!;
    expect(m.channels).toHaveLength(2);
    expect(m.channels[0][50]).toBe(0); // before the clip
    expect(m.channels[0][150]).toBeCloseTo(1); // 0.5 x gain 2
    expect(m.channels[0][350]).toBe(0); // after
    doc.tracks.push({ id: 'tv', target: SETTINGS_ID, path: 'audioVolume.au', keys: [{ t: 10, v: 0 }, { t: 30, v: 1 }] });
    const k = renderAudioMix(doc, { first: 0, last: 39 }, { sampleRate: 100 })!;
    expect(k.channels[0][200]).toBeGreaterThan(0.3);
    expect(k.channels[0][200]).toBeLessThan(0.7);
    (doc.settings.audio as AudioTrackData[])[0].muted = true;
    expect(renderAudioMix(doc, { first: 0, last: 39 })).toBeNull();
  });
  it('round-trips through WAV', () => {
    const a = { sampleRate: 8000, channels: [Float32Array.from([0, 0.5, -0.5]), Float32Array.from([1, -1, 0])] };
    const p = decodeWav16(encodeWav16(a));
    expect(p.sampleRate).toBe(8000);
    expect(p.channels[0][1]).toBeCloseTo(0.5, 3);
    expect(p.channels[1][1]).toBeCloseTo(-1, 3);
  });
});

describe('audio signals', () => {
  it('finds the beats and is repeatable', () => {
    const { doc } = docWithBeats();
    const beat = signalFrames(doc, (doc.settings.audio as AudioTrackData[])[0], 'beat');
    expect(beat.length).toBeGreaterThanOrEqual(96);
    // raw beats every 12 frames (0.5 s at 24 fps): the smoothed signal peaks at 1 there
    const peaks = [...beat].map((v, i) => (v > 0.99 ? i : -1)).filter((i) => i >= 0);
    expect(peaks.length).toBeGreaterThanOrEqual(6);
    for (const p of peaks) expect(Math.min(p % 12, 12 - (p % 12))).toBeLessThanOrEqual(1);
    const a = signalAt(doc, 'drums', 'low', 12.5), b = signalAt(doc, 'au1', 'low', 12.5);
    expect(a).toBe(b);
    expect(signalAt(doc, 'drums', 'level', 1)).toBeGreaterThan(signalAt(doc, 'drums', 'level', 10));
    expect(signalAt(doc, 'nobody', 'level', 1)).toBe(0);
  });
  it('smooths with attack and release, applies gain and threshold', () => {
    const raw = Float32Array.from([0, 1, 1, 0, 0, 0]);
    const instant = processSignal(raw, { attack: 0, release: 0, gain: 1, threshold: 0 });
    expect([...instant]).toEqual([0, 1, 1, 0, 0, 0]);
    const slow = processSignal(raw, { attack: 0, release: 3, gain: 1, threshold: 0 });
    expect(slow[3]).toBeGreaterThan(0.5);
    expect(slow[5]).toBeLessThan(slow[4]);
    const thr = processSignal(Float32Array.from([0.4, 0.8]), { attack: 0, release: 0, gain: 1, threshold: 0.5 });
    expect(thr[0]).toBe(0);
    expect(thr[1]).toBeCloseTo(0.6);
  });
  it('lays a stretch of sound along a brush stroke', () => {
    const { doc } = docWithBeats();
    const spec = { track: 'au1', signal: 'level', from: 0, to: 1 };
    expect(brushAudioValue(spec, 0, doc)).toBeCloseTo(signalAt(doc, 'au1', 'level', 0));
    expect(brushAudioValue(spec, 0.5, doc)).toBeCloseTo(signalAt(doc, 'au1', 'level', 12));
    expect(brushAudioValue(undefined, 0.5, doc)).toBe(0);
  });
});
