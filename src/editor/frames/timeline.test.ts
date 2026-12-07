import { describe, expect, it } from 'vitest';
import { createDocument, drawingAt, DocStore, type Drawing, type Layer, type PDDocument, type Stroke } from '../../core';
import {
  blankFrame, cellState, copyCells, deleteDrawings, duplicateDrawing, ensureDrawingAt, mergeLayers, moveDrawings, newDrawing,
  nextDrawingStart, pasteCells, prevDrawingStart, retimeRange, reverseRange, setHold, setOnN, extendToProjectEnd, extendedRangeOut,
} from './timeline';
import { timelineCommand } from './timelineCommand';

function stroke(id: string): Stroke {
  return { id, kind: 'ink', surface: 's', look: 'l', color: [0, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {} };
}

function setup(spec: [number, number, string[]][]): { doc: PDDocument; layer: Layer } {
  const doc = createDocument({ frames: 48 });
  const layer = doc.layers[0];
  layer.drawings = spec.map(([start, length, strokes], i) => ({ id: `d${i}`, start, length, strokes }));
  for (const [, , ss] of spec) for (const s of ss) doc.strokes.push(stroke(s));
  return { doc, layer };
}
const shape = (l: Layer) => l.drawings.map((d) => [d.start, d.length]);

describe('timeline model', () => {
  it('draws into a new drawing when inside a hold, holding until the old end', () => {
    const { layer } = setup([[0, 48, ['a']]]);
    const d = ensureDrawingAt(layer, 5, 48, 'new');
    expect(shape(layer)).toEqual([[0, 5], [5, 43]]);
    expect(d.start).toBe(5);
    expect(ensureDrawingAt(layer, 5, 48, 'new')).toBe(d);
    expect(ensureDrawingAt(layer, 7, 48, 'add')).toBe(d);
  });

  it('drawing on an empty frame makes a one-frame drawing there (TVPaint)', () => {
    const { layer } = setup([[0, 2, []], [10, 2, []]]);
    const d = ensureDrawingAt(layer, 4, 48);
    expect([d.start, d.length]).toEqual([4, 1]);
    expect(shape(layer)).toEqual([[0, 2], [4, 1], [10, 2]]);
    const after = ensureDrawingAt(layer, 30, 48);
    expect([after.start, after.length]).toEqual([30, 1]);
  });

  it('with auto-hold a drawing on an empty frame holds until the next drawing', () => {
    const { layer } = setup([[0, 2, []], [10, 2, []]]);
    const d = ensureDrawingAt(layer, 4, 48, 'new', true);
    expect([d.start, d.length]).toEqual([4, 6]);
    expect(newDrawing(layer, 20, 48, true).length).toBe(28);
  });

  it('new editor projects start with a one-frame drawing; library default keeps the whole-project hold', () => {
    expect(createDocument({ exposure: 1 }).layers[0].drawings[0].length).toBe(1);
    expect(createDocument({ frames: 48 }).layers[0].drawings[0].length).toBe(48);
  });

  it('cell states: drawing start, held, empty, pre/post behaviour', () => {
    const { layer } = setup([[2, 3, ['a']], [8, 1, []]]);
    expect([0, 2, 3, 5, 8, 9].map((f) => cellState(layer, f))).toEqual(['empty', 'start', 'held', 'empty', 'start', 'empty']);
    layer.preBehavior = 'hold';
    layer.postBehavior = 'loop';
    expect([0, 5, 9].map((f) => cellState(layer, f))).toEqual(['pre', 'empty', 'post']);
  });

  it('empty frames show nothing; pre/post behaviour none / hold / loop / ping-pong', () => {
    const { layer } = setup([[2, 1, []], [3, 2, []], [6, 1, []]]);
    const id = (f: number) => drawingAt(layer, f)?.id ?? '-';
    // gap at 5 stays empty; nothing before 2 or from 7 on by default
    expect([0, 1, 2, 3, 4, 5, 6, 7, 20].map(id)).toEqual(['-', '-', 'd0', 'd1', 'd1', '-', 'd2', '-', '-']);
    layer.preBehavior = 'hold';
    layer.postBehavior = 'hold';
    expect([0, 7, 30].map(id)).toEqual(['d0', 'd2', 'd2']);
    layer.postBehavior = 'loop'; // range 2..6 (5 frames): frame 7 shows frame 2
    expect([7, 8, 9, 10, 11, 12].map(id)).toEqual(['d0', 'd1', 'd1', '-', 'd2', 'd0']);
    layer.postBehavior = 'pingpong'; // 2 3 4 5 6 | 5 4 3 | 2 ...
    expect([7, 8, 9, 10, 11].map(id)).toEqual(['-', 'd1', 'd1', 'd0', 'd1']);
    layer.preBehavior = 'loop';
    expect([1, 0].map(id)).toEqual(['d2', '-']);
  });

  it('new drawing on a drawing start inserts after its hold and pushes later ones', () => {
    const { layer } = setup([[0, 2, []], [2, 2, []]]);
    const d = newDrawing(layer, 0, 48);
    expect(d.start).toBe(2);
    expect(shape(layer)).toEqual([[0, 2], [2, 1], [3, 2]]);
  });

  it('hold longer / shorter ripples', () => {
    const { layer } = setup([[0, 2, []], [2, 2, []], [4, 1, []]]);
    setHold(layer, layer.drawings[0], 4);
    expect(shape(layer)).toEqual([[0, 4], [4, 2], [6, 1]]);
    setHold(layer, layer.drawings[1], 0);
    expect(shape(layer)).toEqual([[0, 4], [4, 1], [5, 1]]);
  });

  it('blank frame', () => {
    const { layer } = setup([[0, 4, []]]);
    blankFrame(layer, 2);
    expect(shape(layer)).toEqual([[0, 2], [2, 2]]);
    blankFrame(layer, 0);
    expect(shape(layer)).toEqual([[0, 1], [1, 2], [3, 2]]);
  });

  it('duplicate clones strokes; delete drops them; ripple closes gaps', () => {
    const { doc, layer } = setup([[0, 2, ['a']], [2, 2, ['b']]]);
    const c = duplicateDrawing(doc, layer, layer.drawings[0]);
    expect(shape(layer)).toEqual([[0, 2], [2, 2], [4, 2]]);
    expect(c.strokes).toHaveLength(1);
    expect(c.strokes[0]).not.toBe('a');
    expect(doc.strokes).toHaveLength(3);
    deleteDrawings(doc, layer, new Set([c.id]), true);
    expect(shape(layer)).toEqual([[0, 2], [2, 2]]);
    expect(doc.strokes.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('prev / next drawing', () => {
    const { layer } = setup([[0, 3, []], [3, 2, []], [8, 1, []]]);
    expect(prevDrawingStart(layer, 4)).toBe(0);
    expect(nextDrawingStart(layer, 4)).toBe(8);
    expect(prevDrawingStart(layer, 6)).toBe(3);
  });

  it('on twos, reverse, retime', () => {
    const { layer } = setup([[0, 1, []], [1, 1, []], [2, 1, []], [3, 5, []]]);
    setOnN(layer, 0, 2, 2);
    expect(shape(layer)).toEqual([[0, 2], [2, 2], [4, 2], [6, 5]]);
    const ids = layer.drawings.map((d) => d.id);
    reverseRange(layer, 0, 4);
    expect(layer.drawings.map((d) => d.id)).toEqual([ids[2], ids[1], ids[0], ids[3]]);
    retimeRange(layer, 0, 4, 0.5);
    expect(shape(layer)).toEqual([[0, 1], [1, 1], [2, 1], [3, 5]]);
  });

  it('move overwrites and trims', () => {
    const { doc, layer } = setup([[0, 2, ['a']], [2, 4, ['b']], [6, 2, ['c']]]);
    moveDrawings(doc, layer, new Set(['d0']), 3);
    expect(layer.drawings.map((d) => [d.id, d.start, d.length])).toEqual([['d1', 2, 1], ['d0', 3, 2], ['d2', 6, 2]]);
  });

  it('copy / paste cells', () => {
    const { doc, layer } = setup([[0, 2, ['a']], [2, 2, ['b']]]);
    const clip = copyCells(doc, [layer], 0, 3);
    expect(clip.span).toBe(4);
    pasteCells(doc, [layer], 10, clip);
    expect(shape(layer)).toEqual([[0, 2], [2, 2], [10, 2], [12, 2]]);
    expect(doc.strokes).toHaveLength(4);
  });

  it('pasted and duplicated drawings bring the keys of their strokes, moved with the drawing', () => {
    const { doc, layer } = setup([[2, 4, ['a', 'b']]]);
    doc.tracks.push({ id: 't1', target: 'a', path: 'transform.t', keys: [{ id: 'k1', t: 2, v: [0, 0, 0] }, { id: 'k2', t: 5, v: [10, 0, 0] }] });
    doc.tracks.push({ id: 't2', target: 'other', path: 'x', keys: [{ t: 0, v: 1 }] });
    const clip = copyCells(doc, [layer], 2, 2);
    const [pasted] = pasteCells(doc, [layer], 20, clip);
    const copyOfA = pasted.strokes[0];
    const tr = doc.tracks.filter((t) => t.target === copyOfA);
    expect(tr).toHaveLength(1);
    expect(tr[0].id).not.toBe('t1');
    expect(tr[0].path).toBe('transform.t');
    expect(tr[0].keys.map((k) => k.t)).toEqual([20, 23]);
    expect(tr[0].keys.map((k) => k.id)).not.toContain('k1');
    expect(doc.tracks.find((t) => t.id === 't1')!.keys.map((k) => k.t)).toEqual([2, 5]); // source untouched
    expect(doc.tracks).toHaveLength(3); // nothing copied for unrelated targets
    const dup = duplicateDrawing(doc, layer, layer.drawings[0]);
    const dupTr = doc.tracks.filter((t) => t.target === dup.strokes[0]);
    expect(dupTr).toHaveLength(1);
    expect(dupTr[0].keys.map((k) => k.t)).toEqual([2 + dup.start - 2, 5 + dup.start - 2]);
  });

  it('merge layers keeps both drawings per span', () => {
    const { doc, layer: lower } = setup([[0, 4, ['a']]]);
    const upper: Layer = { id: 'U', name: 'U', visible: true, drawings: [{ id: 'u0', start: 2, length: 4, strokes: ['b'] }] };
    doc.strokes.push(stroke('b'));
    doc.layers.push(upper);
    mergeLayers(doc, upper, lower);
    expect(doc.layers).toHaveLength(1);
    expect(shape(lower)).toEqual([[0, 2], [2, 2], [4, 2]]);
    expect(lower.drawings[0].strokes).toEqual(['a']);
    expect(lower.drawings[1].strokes).toHaveLength(2);
    expect(lower.drawings[2].strokes).toHaveLength(1);
    expect(new Set(lower.drawings.flatMap((d: Drawing) => d.strokes)).size).toBe(4);
  });
});

describe('TimelineCommand', () => {
  it('undo/redo restores in place', () => {
    const { doc, layer } = setup([[0, 4, ['a']]]);
    const store = new DocStore(doc);
    const first = layer.drawings[0];
    store.execute(timelineCommand('dup', (d) => duplicateDrawing(d, d.layers[0], d.layers[0].drawings[0])));
    expect(shape(layer)).toEqual([[0, 4], [4, 4]]);
    expect(doc.strokes).toHaveLength(2);
    store.undo();
    expect(shape(layer)).toEqual([[0, 4]]);
    expect(layer.drawings[0]).toBe(first);
    expect(doc.strokes).toHaveLength(1);
    store.redo();
    expect(shape(layer)).toEqual([[0, 4], [4, 4]]);
    expect(doc.layers[0]).toBe(layer);
  });

  it('undo removes the keys a paste brought along', () => {
    const { doc, layer } = setup([[0, 4, ['a']]]);
    doc.tracks.push({ id: 't1', target: 'a', path: 'transform.t', keys: [{ t: 0, v: [0, 0, 0] }] });
    const store = new DocStore(doc);
    const clip = copyCells(doc, [layer], 0, 0);
    store.execute(timelineCommand('paste', (d) => pasteCells(d, [d.layers[0]], 10, clip)));
    expect(doc.tracks).toHaveLength(2);
    store.undo();
    expect(doc.tracks.map((t) => t.id)).toEqual(['t1']);
    store.redo();
    expect(doc.tracks).toHaveLength(2);
  });

  it('merges a drag into one step', () => {
    const { doc, layer } = setup([[0, 2, []], [2, 2, []]]);
    const store = new DocStore(doc);
    store.beginGesture('hold');
    for (const n of [3, 4, 5]) store.execute(timelineCommand('Hold', (d) => setHold(d.layers[0], d.layers[0].drawings[0], n), 'hold'));
    store.endGesture();
    expect(shape(layer)).toEqual([[0, 5], [5, 2]]);
    store.undo();
    expect(shape(layer)).toEqual([[0, 2], [2, 2]]);
  });
});

describe('extending the project', () => {
  it('holds the drawing that reached the old end to the new end (shorten then lengthen too)', () => {
    const { doc, layer } = setup([[0, 10, ['a']], [10, 38, ['b']]]);
    doc.settings.frames = 96;
    extendToProjectEnd(doc, 48);
    expect(shape(layer)).toEqual([[0, 10], [10, 86]]);
    expect(drawingAt(layer, 95)?.id).toBe('d1');
    doc.settings.frames = 24; // shortening keeps lengths
    extendToProjectEnd(doc, 96);
    expect(shape(layer)).toEqual([[0, 10], [10, 86]]);
    doc.settings.frames = 200;
    extendToProjectEnd(doc, 24);
    expect(shape(layer)).toEqual([[0, 10], [10, 190]]);
  });
  it('leaves drawings that end before the old end, and moves an out mark on the old last frame', () => {
    const { doc, layer } = setup([[0, 20, ['a']]]);
    doc.settings.frames = 96;
    extendToProjectEnd(doc, 48);
    expect(shape(layer)).toEqual([[0, 20]]);
    expect(extendedRangeOut(47, 48, 96)).toBe(95);
    expect(extendedRangeOut(30, 48, 96)).toBeUndefined();
    expect(extendedRangeOut(undefined, 48, 96)).toBeUndefined();
    expect(extendedRangeOut(47, 48, 24)).toBeUndefined();
  });
});
