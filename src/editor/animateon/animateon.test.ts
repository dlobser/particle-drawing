import { describe, expect, it } from 'vitest';
import { createDocument, DocStore, type Stroke } from '../../core';
import { evaluateTrackObject } from '../../curves/keyframes';
import { DEFAULT_SETTINGS, planAnimateOn, type AnimateOnSettings, type StrokeFacts } from './plan';
import { clearAnimateOnCommand, findHandEdits, findRecordFor, getRecords, HEAD_PATH, runAnimateOnCommand } from './setup';

const facts = (n: number): StrokeFacts[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `k${i}`, length: 240 * (i + 1), center: [100 * (n - i), 0, 0], drawnIndex: i, outlinerIndex: i, depth: 0, drawingStart: 0,
  }));
const ctx = { fps: 24, playhead: 10, rangeStart: 0 };
const S = (p: Partial<AnimateOnSettings>): AnimateOnSettings => ({ ...DEFAULT_SETTINGS, easing: 'linear', ...p });

describe('animate on planning', () => {
  it('speed timing: duration = length / speed', () => {
    const p = planAnimateOn(facts(1), S({ timing: 'speed', speed: 240 }), ctx);
    expect(p[0].start).toBe(10);
    expect(p[0].end).toBeCloseTo(34);
    expect(p[0].keys.map((k) => k.v)).toEqual([0, 1]);
  });
  it('one after another', () => {
    const p = planAnimateOn(facts(3), S({ timing: 'duration', duration: 12, order: 'sequence' }), ctx);
    expect(p.map((x) => x.start)).toEqual([10, 22, 34]);
  });
  it('stagger with overlap in frames and percent', () => {
    const a = planAnimateOn(facts(3), S({ timing: 'duration', duration: 12, order: 'stagger', overlap: 4 }), ctx);
    expect(a.map((x) => x.start)).toEqual([10, 18, 26]);
    const b = planAnimateOn(facts(2), S({ timing: 'duration', duration: 12, order: 'stagger', overlap: 50, overlapUnit: 'percent' }), ctx);
    expect(b.map((x) => x.start)).toEqual([10, 16]);
  });
  it('fit to range spans exactly the range', () => {
    for (const order of ['together', 'sequence', 'stagger'] as const) {
      const p = planAnimateOn(facts(3), S({ timing: 'fit', fitStart: 0, fitEnd: 60, order, overlap: 5 }), ctx);
      expect(Math.min(...p.map((x) => x.start))).toBeCloseTo(0);
      expect(Math.max(...p.map((x) => x.end))).toBeCloseTo(60);
    }
  });
  it('sequence left to right reorders', () => {
    const p = planAnimateOn(facts(3), S({ timing: 'duration', duration: 10, sequence: 'leftRight' }), ctx);
    expect(p.map((x) => x.id)).toEqual(['k2', 'k1', 'k0']);
  });
  it('segment draw-off animates head past 1 to 1 + segLength', () => {
    const p = planAnimateOn(facts(1), S({ reveal: 'segment', segLength: 0.25, timing: 'duration', duration: 20, exit: 'drawOff', hold: 5 }), ctx);
    const v = p[0].keys.map((k) => k.v);
    expect(v[v.length - 1]).toBeCloseTo(1.25);
    expect(p[0].keys[2].t).toBe(35);
  });
  it('whole draw-off uses segment mode with segLength 1', () => {
    const p = planAnimateOn(facts(1), S({ reveal: 'whole', timing: 'duration', duration: 20, exit: 'drawOff', hold: 0 }), ctx);
    expect(p[0].reveal.mode).toBe('segment');
    expect(p[0].keys[p[0].keys.length - 1].v).toBe(2);
  });
  it('as drawn follows the recorded hand', () => {
    const f = facts(1)[0];
    f.raw = { u: [0, 0.5, 0.5, 1], ms: [0, 500, 1500, 2000] }; // hesitation in the middle
    const p = planAnimateOn([f], S({ timing: 'asDrawn' }), ctx);
    const head = (t: number) => evaluateTrackObject({ keys: p[0].keys }, t) as number;
    expect(head(10 + 24)).toBeCloseTo(0.5, 2); // 1 s: hesitating at the middle
    expect(head(10 + 48)).toBeCloseTo(1, 2);
  });
  it('alternate direction flips every other stroke', () => {
    const p = planAnimateOn(facts(2), S({ direction: 'alternate' }), ctx);
    expect(p.map((x) => x.reveal.direction)).toEqual(['forward', 'reverse']);
  });
});

function docWith(n: number) {
  const doc = createDocument();
  for (let i = 0; i < n; i++) doc.strokes.push({ id: `k${i}`, kind: 'ink', surface: '', look: '', color: [0, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {} } as Stroke);
  return new DocStore(doc);
}
const headKeys = (store: DocStore, id: string) => store.doc.tracks.find((t) => t.target === id && t.path === HEAD_PATH)?.keys ?? [];

describe('animate on redo', () => {
  it('replace wipes the previous run in one undo step', () => {
    const store = docWith(2);
    store.execute(runAnimateOnCommand(facts(2), S({ timing: 'duration', duration: 10 }), ctx, { mode: 'replace', wipeHandEdits: true }));
    const first = headKeys(store, 'k0').map((k) => k.id);
    expect(first.length).toBe(2);
    expect(findRecordFor(store.doc, ['k0', 'k1'])?.settings.duration).toBe(10);
    store.execute(runAnimateOnCommand(facts(2), S({ timing: 'duration', duration: 30 }), ctx, { mode: 'replace', wipeHandEdits: true }));
    const second = headKeys(store, 'k0');
    expect(second.some((k) => first.includes(k.id))).toBe(false);
    expect(second.map((k) => k.t)).toEqual([10, 40]);
    expect(getRecords(store.doc).length).toBe(1);
    store.undo();
    expect(headKeys(store, 'k0').map((k) => k.id)).toEqual(first);
  });
  it('lists hand edits and can keep them', () => {
    const store = docWith(1);
    store.execute(runAnimateOnCommand(facts(1), S({ timing: 'duration', duration: 10 }), ctx, { mode: 'replace', wipeHandEdits: true }));
    const tr = store.doc.tracks[0];
    tr.keys[1].v = 0.8; // changed by hand
    tr.keys.push({ id: 'hand', t: 50, v: 0.2 }); // added by hand
    const edits = findHandEdits(store.doc, ['k0']);
    expect(edits.map((e) => e.kind).sort()).toEqual(['added', 'changed']);
    store.execute(runAnimateOnCommand(facts(1), S({ timing: 'duration', duration: 4 }), ctx, { mode: 'replace', wipeHandEdits: false }));
    const keys = headKeys(store, 'k0');
    expect(keys.some((k) => k.id === 'hand')).toBe(true);
    expect(keys.some((k) => k.v === 0.8)).toBe(true);
  });
  it('add after appends after the last key', () => {
    const store = docWith(1);
    store.execute(runAnimateOnCommand(facts(1), S({ timing: 'duration', duration: 10 }), ctx, { mode: 'replace', wipeHandEdits: true }));
    store.execute(runAnimateOnCommand(facts(1), S({ timing: 'duration', duration: 10 }), ctx, { mode: 'addAfter', wipeHandEdits: true }));
    expect(headKeys(store, 'k0').map((k) => k.t)).toEqual([10, 20, 21, 31]);
    expect(getRecords(store.doc).length).toBe(2);
  });
  it('clear removes generated keys and the reveal block', () => {
    const store = docWith(1);
    store.execute(runAnimateOnCommand(facts(1), S({}), ctx, { mode: 'replace', wipeHandEdits: true }));
    store.execute(clearAnimateOnCommand(['k0']));
    expect(store.doc.tracks.length).toBe(0);
    expect(store.doc.strokes[0].reveal).toBeUndefined();
    expect(getRecords(store.doc).length).toBe(0);
  });
});
