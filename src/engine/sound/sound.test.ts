/**
 * Stroke sound (core/sound, engine/sound): the event generator (off = nothing, determinism, sustain
 * seconds / infinite / release, budget, mapping), presets, the live pen generator, the file format,
 * and the mixdown (off = identical to before, on = sound even without clips, signals unchanged).
 */
import { describe, expect, it } from 'vitest';
import { createDocument, newId, type Look, type PDDocument, type Stroke } from '../../core';
import { renderAudioMix } from '../../core/audio/mix';
import { analyseTrack } from '../../core/audio/signals';
import { setDecodedAudio } from '../../core/audio/pcm';
import { parseDocument, serializeDocument } from '../../core/serialize';
import { pathFromPolyline } from '../../curves/bezier';
import {
  createSoundStyle, isStrokeSoundOn, listSoundPresets, LiveSoundGenerator, resolveSoundStyle, soundStyleFromPreset, type SoundStyleParams,
} from '../../core/sound';
import { validateSchema } from '../../io/schema';
import { renderAudio } from '../../io/render/audio';
import { evaluateScene } from '../evaluate';
import { renderStyles } from '../styles';
import { StrokeSoundGenerator, soundEventsAt, generateSoundEvents } from './index';

/** A document with one sound Look and one stroke per [x, y] (frame px, y down) on a drawing [0, frames). */
function setup(style: Partial<SoundStyleParams> = {}, at: [number, number][] = [[960, 540]], frames = 48, on = true): { doc: PDDocument; look: Look; strokes: Stroke[] } {
  const doc = createDocument({ frames: 200 });
  const surface = doc.nodes.find((n) => n.type === 'surface')!;
  const look: Look = { id: newId('lk'), name: 'Sound', styles: [{ type: 'line' }, createSoundStyle(style)] };
  doc.looks.push(look);
  doc.layers[0].drawings = [{ id: 'd0', start: 0, length: frames, strokes: [] }];
  const strokes = at.map(([px, py], i) => {
    // home plane units = frame px, origin at the frame centre, y up
    const x = px - 960, y = 540 - py;
    const path = pathFromPolyline([[x - 50, y, 0], [x, y + 5, 0], [x + 50, y, 0]]);
    const s: Stroke = {
      id: `st${i}`, kind: 'ink', surface: surface.id, look: look.id, color: [0.5, 0.5, 0.5, 1], seed: 11 + i,
      curve: { type: 'bezier', closed: false, count: 3, points: path.points }, channels: { width: { keys: [[0, 8], [1, 8]] } },
    };
    doc.strokes.push(s);
    doc.layers[0].drawings[0].strokes.push(s.id);
    return s;
  });
  doc.settings.strokeSound = on;
  return { doc, look, strokes };
}

const sum = (a: Float32Array) => a.reduce((s, v) => s + Math.abs(v), 0);

describe('stroke sound: model and file format', () => {
  it('off by default; defaults fill in; unknown fields and settings round-trip and validate', () => {
    const doc = createDocument();
    expect(isStrokeSoundOn(doc.settings)).toBe(false);
    expect(resolveSoundStyle({ type: 'sound' }).source).toBe('synth');
    const { doc: d2, look } = setup();
    (look.styles[1] as Record<string, unknown>).futureParam = [1, 2];
    d2.settings.soundFx = { echo: { time: 0.5 }, futureFx: true };
    const back = parseDocument(serializeDocument(d2));
    const st = back.looks.find((l) => l.id === look.id)!.styles[1] as Record<string, unknown>;
    expect(st.type).toBe('sound');
    expect(st.futureParam).toEqual([1, 2]);
    expect((back.settings.soundFx as Record<string, unknown>).futureFx).toBe(true);
    expect(back.settings.strokeSound).toBe(true);
    expect(validateSchema(JSON.parse(serializeDocument(back)))).toEqual([]);
  });

  it('the renderer has no "sound" style; evaluation keeps the style untouched', () => {
    expect(renderStyles.get('sound')).toBeUndefined();
    const { doc, look } = setup();
    const scene = evaluateScene(doc, 3);
    expect(scene.looks.get(look.id)!.styles[1].type).toBe('sound');
  });

  it('four built-in presets, each a complete style', () => {
    const ids = listSoundPresets().map((p) => p.id);
    expect(ids).toEqual(['reed-pluck', 'moth-flutter', 'dust', 'tape-scrub']);
    for (const id of ids) {
      const st = soundStyleFromPreset(id);
      expect(st.type).toBe('sound');
      expect(resolveSoundStyle(st)).toMatchObject({ type: 'sound', map: st.map });
    }
    expect(soundStyleFromPreset('reed-pluck').wave).toBe('pluck');
    expect(soundStyleFromPreset('tape-scrub').source).toBe('sample');
  });
});

describe('stroke sound: event generator', () => {
  it('nothing when the setting is off or no Look has a sound style', () => {
    const { doc } = setup({}, undefined, 48, false);
    expect(new StrokeSoundGenerator(doc).eventsForFrame(5)).toEqual([]);
    expect(soundEventsAt(doc, 5)).toEqual([]);
    const plain = setup();
    plain.doc.looks.forEach((l) => (l.styles = l.styles.filter((s) => s.type !== 'sound')));
    expect(generateSoundEvents(plain.doc, { first: 0, last: 20 })).toEqual([]);
  });

  it('deterministic: same events from a fresh generator, out of order, and through the cache', () => {
    const { doc } = setup({ density: 60 });
    const a = generateSoundEvents(doc, { first: 0, last: 30 });
    expect(a.length).toBeGreaterThan(20);
    const g = new StrokeSoundGenerator(doc);
    const f20 = g.eventsForFrame(20);
    const b = new StrokeSoundGenerator(doc).eventsForRange(0, 30);
    expect(b).toEqual(a);
    expect(f20).toEqual(a.filter((e) => e.time >= 20 / 24 && e.time < 21 / 24));
    expect(soundEventsAt(doc, 20, 1)).toEqual(f20);
    for (const e of a) for (const v of [e.time, e.dur, e.freq, e.gain, e.pan, e.tone]) expect(Number.isFinite(v)).toBe(true);
  });

  it('sustain for a time: sounds from the start, releases, then stops while still on screen', () => {
    // attack 0, sustain 0.5 s, release 0.5 s at 24 fps: silent from frame 24 on
    const { doc } = setup({ attack: 0, sustain: 0.5, release: 0.5, density: 48, sustainMode: 'seconds' }, undefined, 100);
    const g = new StrokeSoundGenerator(doc);
    const level = (f: number) => g.eventsForFrame(f).reduce((s, e) => s + e.gain, 0);
    expect(level(0)).toBeGreaterThan(0);
    expect(level(18)).toBeLessThan(level(4));
    expect(g.eventsForFrame(25)).toEqual([]);
    expect(g.eventsForFrame(80)).toEqual([]);
  });

  it('sustain while on screen: sounds as long as the drawing shows, then releases', () => {
    const { doc } = setup({ attack: 0, sustainMode: 'infinite', release: 0.5, density: 48 }, undefined, 60);
    const g = new StrokeSoundGenerator(doc);
    expect(g.eventsForFrame(59).length).toBeGreaterThan(0);
    // drawing ends at frame 60; release 0.5 s = 12 frames
    expect(g.eventsForFrame(62).length).toBeGreaterThan(0);
    expect(g.eventsForFrame(62).reduce((s, e) => s + e.gain, 0)).toBeLessThan(g.eventsForFrame(59).reduce((s, e) => s + e.gain, 0));
    expect(g.eventsForFrame(75)).toEqual([]);
  });

  it('budget: at most maxGrains per frame, the quietest dropped first', () => {
    const at: [number, number][] = Array.from({ length: 30 }, (_, i) => [100 + i * 50, 100 + i * 30]);
    const { doc } = setup({ density: 240 }, at);
    const all = new StrokeSoundGenerator(doc, { maxGrains: 100000 }).eventsForFrame(4);
    doc.settings.soundFx = { maxGrains: 40 };
    const kept = new StrokeSoundGenerator(doc).eventsForFrame(4);
    expect(all.length).toBeGreaterThan(40);
    expect(kept.length).toBe(40);
    const minKept = Math.min(...kept.map((e) => e.gain));
    const dropped = all.filter((e) => !kept.some((k) => k.seed === e.seed && k.time === e.time));
    expect(Math.max(...dropped.map((e) => e.gain))).toBeLessThanOrEqual(minKept);
  });

  it('mapping: higher on the frame = higher pitch, left = panned left, none = base value', () => {
    const style = { spread: 0, density: 48, map: { ...createSoundStyle().map, spread: { input: 'none' as const, amount: 0 } } };
    const top = generateSoundEvents(setup(style, [[960, 100]]).doc, { first: 2, last: 6 });
    const bottom = generateSoundEvents(setup(style, [[960, 1000]]).doc, { first: 2, last: 6 });
    const left = generateSoundEvents(setup(style, [[100, 540]]).doc, { first: 2, last: 6 });
    const mean = (l: { freq: number }[]) => l.reduce((s, e) => s + e.freq, 0) / l.length;
    expect(mean(top)).toBeGreaterThan(mean(bottom) * 1.5);
    expect(Math.max(...left.map((e) => e.pan))).toBeLessThan(-0.5);
    // a map entry set to 'none' leaves its parameter at the base value
    const flat = generateSoundEvents(setup({ ...style, map: { ...style.map, pitch: { input: 'none', amount: 1 } } }, [[960, 100]]).doc, { first: 2, last: 6 });
    for (const e of flat) expect(e.freq).toBeCloseTo(220, 3);
  });

  it('sample sources read along the line and carry the asset id', () => {
    setDecodedAudio('snd_test', { sampleRate: 8000, channels: [new Float32Array(8000 * 2)] });
    const { doc } = setup({ source: 'sample', asset: 'snd_test', density: 48 });
    const evs = generateSoundEvents(doc, { first: 0, last: 24 });
    expect(evs.length).toBeGreaterThan(0);
    for (const e of evs) {
      expect(e.wave).toBe('sample');
      expect(e.sample).toBe('snd_test');
      expect(e.offset).toBeGreaterThanOrEqual(0);
      expect(e.offset).toBeLessThanOrEqual(2);
    }
  });
});

describe('stroke sound: draw-on', () => {
  const head = (doc: PDDocument, id: string, from: number, to: number) =>
    doc.tracks.push({ id: `t_${id}`, target: id, path: 'reveal.head', keys: [{ t: from, v: 0, in: 'linear', out: 'linear' }, { t: to, v: 1, in: 'linear', out: 'linear' }] });

  it('a line that draws on sounds at its moving tip, from pen down to pen up, then releases', () => {
    const { doc, strokes } = setup({ sustainMode: 'infinite', release: 0.25, attack: 0, density: 240 }, [[960, 540]], 120);
    strokes[0].reveal = { mode: 'whole', head: 1 };
    head(doc, strokes[0].id, 10, 34);
    const gen = new StrokeSoundGenerator(doc);
    const fps = doc.settings.fps;
    // hidden and not yet drawing: silent
    expect(gen.eventsForRange(0, 9)).toHaveLength(0);
    // drawing: grains every frame, panning left to right with the tip (x -> pan), with the tip's speed
    const early = gen.eventsForFrame(11), late = gen.eventsForFrame(32);
    expect(early.length).toBeGreaterThan(0);
    expect(late.length).toBeGreaterThan(0);
    const pan = (e: { pan: number }[]) => e.reduce((a, x) => a + x.pan, 0) / e.length;
    expect(pan(late)).toBeGreaterThan(pan(early));
    // pen up at frame 34: the release fades, then silence although the line stays on screen
    const rel = gen.eventsForFrame(35);
    expect(rel.length).toBeGreaterThan(0);
    expect(Math.max(...rel.map((e) => e.gain))).toBeLessThan(Math.max(...late.map((e) => e.gain)));
    expect(gen.eventsForRange(34 + Math.ceil(0.25 * fps) + 1, 119)).toHaveLength(0);
    // deterministic
    expect(new StrokeSoundGenerator(doc).eventsForFrame(20)).toEqual(gen.eventsForFrame(20));
  });

  it('draw-on that is not animated keeps the whole-line sound', () => {
    const { doc, strokes } = setup({ sustainMode: 'infinite' }, [[960, 540]], 48);
    strokes[0].reveal = { mode: 'whole', head: 1 };
    expect(new StrokeSoundGenerator(doc).eventsForFrame(30).length).toBeGreaterThan(0);
  });
});

describe('stroke sound: live pen input', () => {
  it('turns pen samples into grains in real time, deterministically', () => {
    const style = createSoundStyle({ density: 100 });
    const run = () => {
      const g = new LiveSoundGenerator(style, { frameWidth: 1920, frameHeight: 1080, seed: 5 });
      g.begin(1);
      const out = [];
      for (let i = 0; i <= 50; i++) out.push(...g.push({ x: 200 + i * 20, y: 900 - i * 10, pressure: 0.8, time: 1 + i * 0.01 }));
      return out;
    };
    const a = run();
    expect(a.length).toBeGreaterThan(30);
    expect(run()).toEqual(a);
    for (let i = 1; i < a.length; i++) expect(a[i].time).toBeGreaterThanOrEqual(a[i - 1].time);
    expect(a[a.length - 1].freq).toBeGreaterThan(a[0].freq);
  });
});

describe('stroke sound: mixdown', () => {
  function withClip(doc: PDDocument) {
    const pcm = { sampleRate: 8000, channels: [Float32Array.from({ length: 8000 }, (_, i) => Math.sin(i * 0.05) * 0.3)] };
    setDecodedAudio('clip_test', pcm);
    doc.settings.audio = [{ id: 'au1', name: 'A', volume: 1, clips: [{ id: 'c1', asset: 'clip_test', start: 0, in: 0, length: 1, gain: 1 }] }];
    return doc;
  }

  it('off: the mix is identical to a document without sound styles, and null without clips', () => {
    const { doc } = setup({}, undefined, 48, false);
    expect(renderAudioMix(doc, { first: 0, last: 23 }, { sampleRate: 8000 })).toBeNull();
    withClip(doc);
    const a = renderAudioMix(doc, { first: 0, last: 23 }, { sampleRate: 8000 })!;
    const plain = structuredClone(doc);
    plain.looks.forEach((l) => (l.styles = l.styles.filter((s) => s.type !== 'sound')));
    const b = renderAudioMix(plain, { first: 0, last: 23 }, { sampleRate: 8000 })!;
    expect(a.channels.length).toBe(2);
    for (let c = 0; c < 2; c++) expect(Array.from(a.channels[c])).toEqual(Array.from(b.channels[c]));
  });

  it('on: strokes sound even with no clips; bounded and finite; WAV/video path returns audio', async () => {
    const { doc } = setup({ density: 40 });
    const mix = renderAudioMix(doc, { first: 0, last: 23 }, { sampleRate: 8000 });
    expect(mix).not.toBeNull();
    for (const ch of mix!.channels) {
      expect(sum(ch)).toBeGreaterThan(1);
      for (const v of ch) {
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v)).toBeLessThanOrEqual(1);
      }
    }
    const viaIo = await renderAudio(doc, 0, 23, 8000);
    expect(viaIo).not.toBeNull();
    expect(Array.from(viaIo!.channels[0])).toEqual(Array.from(mix!.channels[0]));
    // a later range still hears what began before it (pre-roll), and repeats exactly
    const late = renderAudioMix(doc, { first: 10, last: 20 }, { sampleRate: 8000 })!;
    const again = renderAudioMix(doc, { first: 10, last: 20 }, { sampleRate: 8000 })!;
    expect(sum(late.channels[0])).toBeGreaterThan(0.1);
    expect(Array.from(again.channels[0])).toEqual(Array.from(late.channels[0]));
  });

  it('on: per-track signal analysis does not hear strokes (no feedback loop)', () => {
    const { doc } = setup({ density: 40 }, undefined, 48, false);
    withClip(doc);
    const track = (doc.settings.audio as never[])[0];
    const off = analyseTrack(doc, track);
    doc.settings.strokeSound = true;
    const on = analyseTrack(doc, track);
    expect(Array.from(on.raw.level)).toEqual(Array.from(off.raw.level));
    // the full mix does change
    const full = renderAudioMix(doc, { first: 0, last: 23 }, { sampleRate: 8000 })!;
    doc.settings.strokeSound = false;
    const plain = renderAudioMix(doc, { first: 0, last: 23 }, { sampleRate: 8000 })!;
    expect(Array.from(full.channels[0])).not.toEqual(Array.from(plain.channels[0]));
  });
});
