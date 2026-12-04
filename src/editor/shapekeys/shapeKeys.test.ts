import { beforeEach, describe, expect, it } from 'vitest';
import { createDocument, type Stroke } from '../../core';
import { shapeKeysOf, shapeTrackFor } from '../../core/tween/shapeKeys';
import { evaluateScene } from '../../engine/evaluate';
import { useEditState } from '../edit/editState';
import { transformPoints, transformStroke } from '../edit/ops';
import '../keys/keying'; // pending overrides + "drop pending on frame change"
import { useKeys } from '../keys/keyStore';
import { moveKeys, tracksEdit } from '../keys/ops';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { commitStrokeEdits, keyShapeSelected, pendingShape, removeAllShapeKeys, useShapeKeyPrefs, viewStrokeOf } from './shapeKeys';

const line = (y: number) => [0, y, 0, 0, y, 0, 30, y, 0, 100, y, 0, 70, y, 0, 100, y, 0];

function setup() {
  const doc = createDocument({ fps: 24, frames: 48 });
  const s: Stroke = {
    id: 's1', kind: 'ink', surface: doc.nodes[1].id, look: doc.looks[0].id, color: [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed: false, count: 2, points: line(0) }, channels: { width: { keys: [[0, 8], [1, 8]] } },
  };
  doc.strokes.push(s);
  doc.layers[0].drawings[0].strokes.push(s.id);
  doc.layers[0].drawings[0].length = 30;
  docStore.replaceDocument(doc);
  useEditor.setState({ frame: 0, selection: ['s1'] });
  useKeys.setState({ pending: new Map(), autoKey: false, selected: new Set() });
  useShapeKeyPrefs.setState({ includeChannels: true, selectedOnly: false });
  useEditState.getState().setLevel('stroke');
}
const go = (f: number) => useEditor.getState().setFrame(f);
const keys = () => shapeKeysOf(shapeTrackFor(docStore.doc, 's1'));
const shown = () => viewStrokeOf('s1')!.curve.points[1];
const rendered = (f: number) => evaluateScene(docStore.doc, f).strokes.find((e) => e.stroke.id === 's1')!.stroke.curve.points[1];
/** What the Edit tool does when the whole stroke is dragged by dy. */
const drag = (dy: number, from = viewStrokeOf('s1')!) => docStore.execute(commitStrokeEdits([transformStroke(from, (p) => [p[0], p[1] + dy, p[2]])], 'Move strokes'));

beforeEach(setup);

describe('shape keys in the editor', () => {
  it('without shape keys an edit changes the stroke as before', () => {
    drag(5);
    expect(docStore.doc.strokes[0].curve.points[1]).toBe(5);
    expect(keys().length).toBe(0);
  });

  it('Key shape, edit between keys (pending), Key shape again, interpolated halfway; undo', () => {
    keyShapeSelected();
    expect(keys().map((k) => k.t)).toEqual([0]);
    go(12);
    drag(100);
    // auto key off: pending (changed, not keyed) - shown and rendered at this frame only
    expect(pendingShape('s1')).toBeTruthy();
    expect(keys().length).toBe(1);
    expect(shown()).toBe(100);
    expect(rendered(12)).toBe(100);
    expect(rendered(11)).toBe(0);
    // changing frame discards it
    go(13);
    expect(pendingShape('s1')).toBeUndefined();
    expect(shown()).toBe(0);
    go(12);
    drag(100);
    keyShapeSelected();
    expect(pendingShape('s1')).toBeUndefined();
    expect(keys().map((k) => k.t)).toEqual([0, 12]);
    go(6);
    expect(shown()).toBeCloseTo(50, 9);
    expect(rendered(6)).toBeCloseTo(50, 9);
    // the document stroke itself is not modified by any of this
    expect(docStore.doc.strokes[0].curve.points[1]).toBe(0);
    docStore.undo();
    expect(keys().length).toBe(1);
  });

  it('auto key: an edit between keys adds a key; an edit on a key changes that key', () => {
    keyShapeSelected();
    go(12);
    drag(100);
    keyShapeSelected();
    useKeys.getState().set({ autoKey: true });
    go(6);
    // like the Edit tool: every move applies pointer-down originals + the offset so far
    const start = viewStrokeOf('s1')!;
    docStore.beginGesture('drag');
    drag(10, start); // 50 -> 60: makes the key
    drag(0, start); // a second move in the same drag updates that key
    docStore.endGesture();
    expect(keys().map((k) => k.t)).toEqual([0, 6, 12]);
    expect(shown()).toBeCloseTo(50, 9);
    go(12);
    drag(-20);
    expect(keys().map((k) => k.t)).toEqual([0, 6, 12]);
    expect(keys()[2].shape.curve.points[1]).toBe(80);
    docStore.undo();
    expect(keys()[2].shape.curve.points[1]).toBe(100);
    docStore.undo();
    expect(keys().map((k) => k.t)).toEqual([0, 12]);
  });

  it('Escape (cancel gesture) restores the pending state of before the drag', () => {
    keyShapeSelected();
    go(12);
    const start = viewStrokeOf('s1')!;
    docStore.beginGesture('drag');
    drag(30, start);
    drag(60, start);
    expect(shown()).toBe(60);
    docStore.cancelGesture();
    expect(pendingShape('s1')).toBeUndefined();
    expect(shown()).toBe(0);
  });

  it('moving a key in the dope sheet retimes the motion; the key keeps its shape', () => {
    keyShapeSelected();
    go(12);
    drag(100);
    keyShapeSelected();
    const id = keys()[1].id!;
    docStore.execute(tracksEdit('Move keys', (doc) => moveKeys(doc, new Set([id]), 8)));
    expect(keys().map((k) => k.t)).toEqual([0, 20]);
    expect(rendered(10)).toBeCloseTo(50, 9);
    expect(rendered(20)).toBe(100);
    docStore.undo();
    expect(keys().map((k) => k.t)).toEqual([0, 12]);
  });

  it('Key selected points only: a partial key pins just those points', () => {
    keyShapeSelected();
    go(20);
    drag(0);
    keyShapeSelected();
    go(10);
    useShapeKeyPrefs.setState({ selectedOnly: true });
    useEditState.getState().setLevel('point');
    useEditState.getState().setPoints({ s1: [1] });
    const v = viewStrokeOf('s1')!;
    // move point 1 (and its handles) up: pending, then key the selected point only
    docStore.execute(commitStrokeEdits([transformPoints(v, new Map([[1, 1]]), (p) => [p[0], p[1] + 40, p[2]])], 'Move points'));
    keyShapeSelected();
    const k = keys().find((x) => x.t === 10)!;
    expect(k.shape.pins).toEqual([1]);
    expect(viewStrokeOf('s1')!.curve.points[10]).toBeCloseTo(40, 9);
    expect(viewStrokeOf('s1')!.curve.points[1]).toBeCloseTo(0, 9);
  });

  it('Remove all shape keys keeps the shape shown at the current frame', () => {
    keyShapeSelected();
    go(12);
    drag(100);
    keyShapeSelected();
    go(6);
    removeAllShapeKeys();
    expect(shapeTrackFor(docStore.doc, 's1')).toBeUndefined();
    expect(docStore.doc.strokes[0].curve.points[1]).toBeCloseTo(50, 9);
  });
});
