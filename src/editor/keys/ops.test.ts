import { describe, expect, it } from 'vitest';
import { createDocument, DocStore, type Track } from '../../core';
import { evaluateTrackObject } from '../../curves/keyframes';
import {
  applyEase, bakeKeys, copyKeys, deleteKeys, insertKeyPreserving, moveKeys, pasteKeys, scaleKeys, simplifyKeys, staggerKeys, tracksEdit,
} from './ops';

function setup() {
  const doc = createDocument();
  const a: Track = { id: 'ta', target: 'A', path: 'reveal.head', keys: [{ id: 'a1', t: 0, v: 0 }, { id: 'a2', t: 10, v: 1 }, { id: 'a3', t: 20, v: 0.5 }] };
  const b: Track = { id: 'tb', target: 'B', path: 'reveal.head', keys: [{ id: 'b1', t: 0, v: 0 }, { id: 'b2', t: 10, v: 1 }] };
  doc.tracks.push(a, b);
  return { doc, store: new DocStore(doc) };
}
const times = (t: Track) => t.keys.map((k) => k.t);

describe('key ops', () => {
  it('move, with and without ripple; undo restores', () => {
    const { doc, store } = setup();
    store.execute(tracksEdit('move', (d) => moveKeys(d, new Set(['a2']), 3)));
    expect(times(doc.tracks[0])).toEqual([0, 13, 20]);
    store.undo();
    expect(times(doc.tracks[0])).toEqual([0, 10, 20]);
    moveKeys(doc, new Set(['a2']), 5, true);
    expect(times(doc.tracks[0])).toEqual([0, 15, 25]);
  });
  it('moving onto another key replaces it', () => {
    const { doc } = setup();
    moveKeys(doc, new Set(['a2']), 10);
    expect(doc.tracks[0].keys.map((k) => k.id)).toEqual(['a1', 'a2']);
  });
  it('scale about a pivot', () => {
    const { doc } = setup();
    scaleKeys(doc, new Set(['a1', 'a2', 'a3']), 0, 2);
    expect(times(doc.tracks[0])).toEqual([0, 20, 40]);
  });
  it('delete removes keys and empty tracks', () => {
    const { doc } = setup();
    deleteKeys(doc, new Set(['b1', 'b2']));
    expect(doc.tracks.length).toBe(1);
  });
  it('copy / paste at playhead, reversed, and onto other objects', () => {
    const { doc } = setup();
    const clip = copyKeys(doc, new Set(['a1', 'a2']))!;
    expect(clip.span).toBe(10);
    pasteKeys(doc, clip, 30);
    expect(times(doc.tracks[0])).toEqual([0, 10, 20, 30, 40]);
    pasteKeys(doc, clip, 50, { reversed: true });
    expect(doc.tracks[0].keys.filter((k) => k.t >= 50).map((k) => k.v)).toEqual([1, 0]);
    pasteKeys(doc, clip, 100, { targets: ['C'] });
    expect(doc.tracks.find((t) => t.target === 'C')!.keys.length).toBe(2);
    pasteKeys(doc, clip, 0, { replace: true });
    expect(doc.tracks[0].keys.filter((k) => k.t <= 10).length).toBe(2);
  });
  it('stagger offsets objects in selection order', () => {
    const { doc } = setup();
    staggerKeys(doc, new Set(['a1', 'a2', 'b1', 'b2']), 5, ['B', 'A']);
    expect(times(doc.tracks[1])).toEqual([0, 10]);
    expect(times(doc.tracks[0])).toEqual([5, 15, 20]);
  });
  it('insert key preserves the curve shape', () => {
    const { doc } = setup();
    const tr = doc.tracks[0];
    const before = [2, 4.5, 7, 13, 17].map((t) => evaluateTrackObject(tr, t) as number);
    insertKeyPreserving(tr, 6);
    const after = [2, 4.5, 7, 13, 17].map((t) => evaluateTrackObject(tr, t) as number);
    after.forEach((v, i) => expect(v).toBeCloseTo(before[i], 3));
    expect(tr.keys.length).toBe(4);
  });
  it('bake and simplify', () => {
    const { doc } = setup();
    bakeKeys(doc, new Set(['a1', 'a2']));
    expect(doc.tracks[0].keys.length).toBe(12);
    const ids = new Set(doc.tracks[0].keys.map((k) => k.id!));
    simplifyKeys(doc, ids, 0.02);
    expect(doc.tracks[0].keys.length).toBeLessThan(12);
  });
  it('ease presets', () => {
    const { doc } = setup();
    applyEase(doc, new Set(['a1', 'a2']), 'easeIn');
    const tr = doc.tracks[0];
    expect(evaluateTrackObject(tr, 2) as number).toBeLessThan(0.1);
    applyEase(doc, new Set(['b1', 'b2']), 'bounce');
    expect(doc.tracks[1].keys.length).toBe(11);
  });
});

describe('dope sheet rows', () => {
  it('lists layers with several drawings as layer rows and can hide unkeyed objects', async () => {
    const { buildRows } = await import('./model');
    const { createDocument } = await import('../../core/defaults');
    const doc = createDocument({ frames: 24 });
    doc.layers[0].drawings = [{ id: 'd1', start: 0, length: 4, strokes: [] }, { id: 'd2', start: 4, length: 8, strokes: [] }];
    const cam = doc.nodes[0].id;
    const rows = buildRows(doc, { objects: [cam], collapsed: new Set(), filter: '', layers: true });
    expect(rows.map((r) => r.kind)).toEqual(['summary', 'layer', 'object']);
    expect(rows[1].layerId).toBe(doc.layers[0].id);
    expect(buildRows(doc, { objects: [cam], collapsed: new Set(), filter: '', onlyKeyed: true }).map((r) => r.kind)).toEqual(['summary']);
  });
});
