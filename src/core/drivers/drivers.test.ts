import { describe, expect, it } from 'vitest';
import { setDecodedAudio } from '../audio/pcm';
import { createDocument } from '../defaults';
import { createNode } from '../nodes';
import { loadDocument, serializeDocument } from '../serialize';
import type { PDDocument, Stroke } from '../types';
import {
  applyDriverStep, createDriver, driverGraph, drivenValueAt, evaluateDrivers, fbmNoise, hasChannelScale, mapThrough, scaledChannels, waveValue,
  type Driver, type DriverEntry,
} from './index';

function stroke(id: string, x: number, extra: Partial<Stroke> = {}): Stroke {
  return {
    id, kind: 'ink', surface: 'home', look: '', color: [0, 0, 0, 1], seed: 3,
    curve: { type: 'bezier', closed: false, count: 2, points: [x, 0, 0, x, 0, 0, x, 0, 0, x + 100, 0, 0, x + 100, 0, 0, x + 100, 0, 0] },
    channels: { width: { keys: [[0, 10], [1, 10]] } },
    ...extra,
  };
}

function doc(): PDDocument {
  const d = createDocument({ fps: 24, frames: 96 });
  const swirl = createNode('force', { name: 'Swirl 1', kind: 'swirl', strength: 5 });
  swirl.id = 'f1';
  const other = createNode('force', { name: 'Pull', kind: 'pull', strength: 2 });
  other.id = 'f2';
  const g = createNode('group', { name: 'G' });
  g.id = 'g1';
  d.nodes.push(swirl, other, g);
  d.strokes.push(stroke('s1', 50, { group: 'g1' }), stroke('s2', -100, { group: 'g1' }), stroke('s3', 0, { group: 'g1' }));
  d.layers[0].drawings[0].strokes.push('s1', 's2', 's3');
  return d;
}

const entry = (target: string, path: string, stack: Driver[], extra: Partial<DriverEntry> = {}): DriverEntry => ({ id: `e_${target}_${path}`, target, path, stack, ...extra });
const val = (d: PDDocument, t: string, p: string, f = 0) => drivenValueAt(d, t, p, f);

describe('driver maths', () => {
  it('combines with amount as gain (add) or blend (others)', () => {
    expect(applyDriverStep(10, 3, 'add', 2)).toBe(16);
    expect(applyDriverStep(10, 0.5, 'multiply', 1)).toBe(5);
    expect(applyDriverStep(10, 0.5, 'multiply', 0.5)).toBe(7.5);
    expect(applyDriverStep(10, 4, 'replace', 1)).toBe(4);
    expect(applyDriverStep(10, 4, 'min', 1)).toBe(4);
    expect(applyDriverStep(10, 4, 'max', 1)).toBe(10);
  });
  it('waves, noise and ranges', () => {
    expect(waveValue('sine', 0.25)).toBeCloseTo(1);
    expect(waveValue('triangle', 0)).toBeCloseTo(0);
    expect(waveValue('triangle', 0.25)).toBeCloseTo(1);
    expect(waveValue('saw', 0)).toBeCloseTo(0);
    expect(waveValue('square', 0.1)).toBe(1);
    expect(waveValue('pulse', 0.5, 0.25)).toBe(0);
    // looping noise repeats after the loop length
    expect(fbmNoise(0.3, 2, 3, 9, 2)).toBeCloseTo(fbmNoise(2.3, 2, 3, 9, 2), 6);
    expect(Math.abs(fbmNoise(1.37, 1, 2, 4))).toBeLessThanOrEqual(1);
    expect(mapThrough(0.5, [0, 1], undefined, [10, 20])).toBe(15);
    expect(mapThrough(5, [0, 10], { keys: [[0, 0], [1, 0]] }, [0, 1])).toBe(0);
    expect(mapThrough(7)).toBe(7);
  });
});

describe('driver graph', () => {
  it('orders sources first and reports loops by name', () => {
    const d = doc();
    d.drivers = [
      entry('f1', 'strength', [createDriver('link', { source: 'f2', path: 'strength' })]),
      entry('s1', 'reveal.head', [createDriver('expression', { expr: 'prop(@f1, "strength") / 10' })]),
    ];
    const g = driverGraph(d);
    expect(g.order.indexOf('f1|strength')).toBeLessThan(g.order.indexOf('s1|reveal.head'));
    expect(g.cycles.size).toBe(0);
    expect([...g.dependents(['f2|strength'])].sort()).toEqual(['f1|strength', 'f2|strength', 's1|reveal.head']);
    d.drivers.push(entry('f2', 'strength', [createDriver('link', { source: 's1', path: 'reveal.head' })]));
    const g2 = driverGraph(d);
    expect(g2.cycles.size).toBe(3);
    const msg = g2.cycles.get('f1|strength')!;
    expect(msg).toMatch(/^Loop: /);
    expect(msg).toContain('Swirl 1 strength');
    expect(msg).toContain('Pull strength');
    // loop members fall back to their base values with the error
    const r = val(d, 'f1', 'strength');
    expect(r.value).toBe(5);
    expect(r.error).toMatch(/Loop/);
    const all = evaluateDrivers(d, 0);
    expect(all.errors.get('f2|strength')).toMatch(/Loop/);
  });
  it('reports a property reading itself', () => {
    const d = doc();
    d.drivers = [entry('f1', 'strength', [createDriver('expression', { expr: 'prop("Swirl 1", "strength") + 1' })])];
    expect(val(d, 'f1', 'strength').error).toMatch(/reads itself/);
  });
});

describe('driver evaluation', () => {
  it('links follow another property with range, curve and delay', () => {
    const d = doc();
    d.tracks.push({ id: 't', target: 'f2', path: 'strength', keys: [{ t: 0, v: 0, in: 'linear', out: 'linear' }, { t: 10, v: 10, in: 'linear', out: 'linear' }] });
    d.drivers = [entry('f1', 'strength', [createDriver('link', { source: 'f2', path: 'strength', rangeIn: [0, 10], rangeOut: [0, 100], delay: 2 })])];
    expect(val(d, 'f1', 'strength', 6).value).toBeCloseTo(40);
    expect(val(d, 'f2', 'strength', 6).value).toBeCloseTo(6); // undriven source: keyed value
  });
  it('runs stacks in order: expression sees value, base and earlier drivers', () => {
    const d = doc();
    d.drivers = [entry('f1', 'strength', [
      createDriver('wave', { shape: 'square', period: 24, amount: 2 }),
      createDriver('expression', { expr: 'value * 10 + base' }),
    ])];
    expect(val(d, 'f1', 'strength', 1).value).toBeCloseTo((5 + 2) * 10 + 5);
  });
  it('falls back to the base value with a plain error for a broken formula', () => {
    const d = doc();
    d.drivers = [entry('f1', 'strength', [createDriver('expression', { expr: 'prop("Nobody", "x")' })])];
    const r = val(d, 'f1', 'strength');
    expect(r.value).toBe(5);
    expect(r.error).toBe('There is no object named "Nobody"');
  });
  it('valueAt reads this property at another time', () => {
    const d = doc();
    d.tracks.push({ id: 't', target: 'f1', path: 'strength', keys: [{ t: 0, v: 0, in: 'linear', out: 'linear' }, { t: 24, v: 24, in: 'linear', out: 'linear' }] });
    d.drivers = [entry('f1', 'strength', [createDriver('expression', { expr: 'valueAt(time - 0.25)' })])];
    expect(val(d, 'f1', 'strength', 12).value).toBeCloseTo(6);
  });
  it('is deterministic: same frame, same value', () => {
    const d = doc();
    d.drivers = [entry('f1', 'strength', [createDriver('noise', { frequency: 3 }), createDriver('random', { hold: 4 }), createDriver('expression', { expr: 'value + noise(frame / 12 + seed) + random(frame)' })])];
    const a = evaluateDrivers(d, 17).values, b = evaluateDrivers(d, 17).values;
    expect(a).toEqual(b);
    expect(evaluateDrivers(d, 18).values[0].value).not.toBe(a[0].value);
  });
  it('members entries reach every inheriting stroke with index / count (Index driver, left to right)', () => {
    const d = doc();
    d.drivers = [entry('g1', 'reveal.head', [createDriver('index', { order: 'leftRight', range: [0, 1], mode: 'replace' })], { members: true })];
    const r = evaluateDrivers(d, 0);
    const by = Object.fromEntries(r.values.map((v) => [v.target, v.value]));
    expect(by).toEqual({ s2: 0, s3: 0.5, s1: 1 });
    d.drivers = [entry('g1', 'reveal.head', [createDriver('expression', { expr: 'index / (count - 1)' })], { members: true })];
    const r2 = Object.fromEntries(evaluateDrivers(d, 0).values.map((v) => [v.target, v.value]));
    expect(r2).toEqual({ s1: 0, s2: 0.5, s3: 1 });
  });
  it('drives channel curves along the line with u', () => {
    const d = doc();
    d.drivers = [entry('s1', 'channels.width', [createDriver('expression', { expr: 'value * (1 + u)' })])];
    const c = val(d, 's1', 'channels.width').value as { keys: [number, number][] };
    expect(c.keys.length).toBeGreaterThan(8);
    expect(c.keys[0][1]).toBeCloseTo(10);
    expect(c.keys[c.keys.length - 1][1]).toBeCloseTo(20);
  });
  it('clamps to the property range and rounds integers', () => {
    const d = doc();
    d.drivers = [entry('s1', 'reveal.head', [createDriver('expression', { expr: '-5' })])];
    expect(val(d, 's1', 'reveal.head').value).toBe(0);
  });
  it('follows an audio signal and repeats exactly', () => {
    const d = doc();
    const sr = 8000, x = new Float32Array(sr * 2);
    for (let i = 0; i < x.length; i++) x[i] = i < sr ? Math.sin(i * 0.3) * 0.8 : 0;
    setDecodedAudio('snd_d', { sampleRate: sr, channels: [x] });
    d.settings.audio = [{ id: 'au', name: 'drums', volume: 1, clips: [{ id: 'c', asset: 'snd_d', start: 0, in: 0, length: 2 }] }];
    d.drivers = [entry('f1', 'strength', [createDriver('audio', { track: 'au', signal: 'level', mode: 'multiply', rangeOut: [0, 1] })])];
    const loud = val(d, 'f1', 'strength', 6).value as number, quiet = val(d, 'f1', 'strength', 40).value as number;
    expect(loud).toBeGreaterThan(4);
    expect(quiet).toBeLessThan(0.5);
    expect(val(d, 'f1', 'strength', 6).value).toBe(loud);
    d.drivers = [entry('f1', 'strength', [createDriver('expression', { expr: 'audio("drums", "level") * 40' })])];
    expect(val(d, 'f1', 'strength', 6).value).toBeGreaterThan(30);
  });
});

describe('channel multipliers and the file', () => {
  it('scales channels', () => {
    const s = stroke('s', 0, { channelMul: { width: 2 }, channelOffset: { hue: 30 } });
    expect(hasChannelScale(s)).toBe(true);
    const c = scaledChannels(s);
    expect(c.width.keys[0][1]).toBe(20);
    expect(c.hue.keys[0][1]).toBe(30);
    expect(s.channels.width.keys[0][1]).toBe(10);
    expect(hasChannelScale(stroke('t', 0))).toBe(false);
  });
  it('saves and loads drivers, keeping unknown fields', () => {
    const d = doc();
    d.drivers = [{ ...entry('f1', 'strength', [{ ...createDriver('noise'), future: 1 } as Driver]), extra: 'kept' }];
    const back = loadDocument(JSON.parse(serializeDocument(d)));
    expect(back.drivers![0].extra).toBe('kept');
    expect((back.drivers![0].stack[0] as Record<string, unknown>).future).toBe(1);
    const old = JSON.parse(serializeDocument(d));
    delete old.drivers;
    expect(loadDocument(old).drivers).toEqual([]);
  });
});
