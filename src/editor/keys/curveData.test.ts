/** Curves tab data for shape keys: a timing graph (key index over time) that matches the shape evaluation. */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDocument, type Stroke } from '../../core';
import { shapeKeysOf, shapeKeyType, shapeTrackFor } from '../../core/tween/shapeKeys';
import { evaluateScene } from '../../engine/evaluate';
import { useEditState } from '../edit/editState';
import { transformStroke } from '../edit/ops';
import { commitStrokeEdits, keyShapeSelected, useShapeKeyPrefs, viewStrokeOf } from '../shapekeys/shapeKeys';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { curveValueAt, graphCurves, keyGraphValue, setShapeKeySlope, shapeKeyHandleSlope, shapeProgress, valueRange } from './curveData';
import './keying';
import { useKeys } from './keyStore';
import { buildRows } from './model';
import { deleteKeys, moveKeys, setTangents, tracksEdit } from './ops';

const line = (y: number) => [0, y, 0, 0, y, 0, 30, y, 0, 100, y, 0, 70, y, 0, 100, y, 0];

/** A stroke with shape keys at the given frames, moved up by 100 per key (so y = 100 x key index). */
function setup(frames: number[]) {
  const doc = createDocument({ fps: 24, frames: 48 });
  const s: Stroke = {
    id: 's1', kind: 'ink', surface: doc.nodes[1].id, look: doc.looks[0].id, color: [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed: false, count: 2, points: line(0) }, channels: { width: { keys: [[0, 8], [1, 8]] } },
  };
  doc.strokes.push(s);
  doc.layers[0].drawings[0].strokes.push(s.id);
  doc.layers[0].drawings[0].length = 48;
  docStore.replaceDocument(doc);
  useEditor.setState({ frame: 0, selection: ['s1'] });
  useKeys.setState({ pending: new Map(), autoKey: false, selected: new Set() });
  useShapeKeyPrefs.setState({ includeChannels: true, selectedOnly: false });
  useEditState.getState().setLevel('stroke');
  frames.forEach((f, i) => {
    useEditor.getState().setFrame(f);
    if (i > 0) {
      const v = viewStrokeOf('s1')!;
      docStore.execute(commitStrokeEdits([transformStroke(v, (p) => [p[0], i * 100, p[2]])], 'Move'));
    }
    keyShapeSelected();
  });
}
const track = () => shapeTrackFor(docStore.doc, 's1')!;
const keys = () => track().keys;
const ids = () => shapeKeysOf(track()).map((k) => k.id!);
/** The point's y as evaluated (y = 100 x progress when the timing graph is right). */
const y = (t: number) => evaluateScene(docStore.doc, t).strokeById!.get('s1')!.curve.points[1];
const shapeCurve = () => graphCurves(buildRows(docStore.doc, { objects: ['s1'], collapsed: new Set(), filter: '' }).filter((r) => r.track), new Set())[0];

function expectMatchesEvaluation() {
  for (let t = -2; t <= 40; t += 0.5) expect(y(t)).toBeCloseTo(100 * shapeProgress(keys(), t), 6);
}

describe('shape keys in the Curves tab', () => {
  beforeEach(() => setup([0, 12, 24]));

  it('the Shape row graphs a timing curve: key index over time, matching the shape evaluation', () => {
    const c = shapeCurve();
    expect(c.shape).toBe(true);
    expect(c.track.path).toBe('shape');
    expect(keys().map((_, i) => keyGraphValue(c, i))).toEqual([0, 1, 2]);
    expect(valueRange([c])).toEqual([0, 2]);
    expect(curveValueAt(c, -5)).toBe(0);
    expect(curveValueAt(c, 12)).toBe(1);
    expect(curveValueAt(c, 30)).toBe(2);
    expect(curveValueAt(c, 6)).toBeGreaterThan(0);
    expect(curveValueAt(c, 6)).toBeLessThan(1);
    expectMatchesEvaluation();
  });

  it('moving a key in time retimes the graph (and the shape); undo', () => {
    const mid = ids()[1];
    docStore.execute(tracksEdit('Move keys', (d) => moveKeys(d, new Set([mid]), 6)));
    expect(keys().map((k) => k.t)).toEqual([0, 18, 24]);
    expect(shapeProgress(keys(), 18)).toBe(1);
    expect(shapeProgress(keys(), 12)).toBeLessThan(1);
    expectMatchesEvaluation();
    docStore.undo();
    expect(keys().map((k) => k.t)).toEqual([0, 12, 24]);
  });

  it('key types (Tangent list / Shape key type) change the graph like the shape: linear, hold, flat', () => {
    const all = new Set(ids());
    docStore.execute(tracksEdit('Linear', (d) => setTangents(d, all, 'linear')));
    expect(keys().map((k) => shapeKeyType(k))).toEqual(['linear', 'linear', 'linear']);
    expect(shapeProgress(keys(), 3)).toBeCloseTo(0.25, 9);
    expectMatchesEvaluation();
    docStore.execute(tracksEdit('Hold', (d) => setTangents(d, all, 'stepped')));
    expect(shapeProgress(keys(), 11.9)).toBe(0);
    expect(shapeProgress(keys(), 12)).toBe(1);
    expectMatchesEvaluation();
    docStore.undo();
    docStore.undo();
    expect(keys().map((k) => shapeKeyType(k))).toEqual(['smooth', 'smooth', 'smooth']);
  });

  it('handles: only inner keys; dragging one sets a custom speed (graph and shape agree)', () => {
    expect(shapeKeyHandleSlope(keys(), 0, 'out')).toBeNull();
    expect(shapeKeyHandleSlope(keys(), 2, 'in')).toBeNull();
    const smooth = shapeKeyHandleSlope(keys(), 1, 'out')!;
    expect(smooth).toBeGreaterThan(0);
    docStore.execute(tracksEdit('Edit tangent', (d) => {
      setShapeKeySlope(d.tracks.find((t) => t.path === 'shape')!.keys, 1, 'out', smooth * 2);
    }));
    expect(shapeKeyType(keys()[1])).toBe('custom');
    expect(keys()[1].outSlope).toBeCloseTo(2, 2);
    expect(keys()[1].inSlope).toBeCloseTo(2, 2); // not broken: both sides
    expect(shapeKeyHandleSlope(keys(), 1, 'out')!).toBeCloseTo(smooth * 2, 1);
    expectMatchesEvaluation();
  });

  it('a segment timing curve shows in the graph', () => {
    docStore.execute(tracksEdit('Timing', (d) => {
      (d.tracks.find((t) => t.path === 'shape')!.keys[0] as { timing?: unknown }).timing = { keys: [[0, 0, 0, 0], [0.5, 0.1, 0.5, 0.5], [1, 1, 3, 3]] };
    }));
    expect(shapeProgress(keys(), 6)).toBeLessThan(0.3);
    expectMatchesEvaluation();
  });

  it('deleting a key from the graph selection removes it from the shape track', () => {
    docStore.execute(tracksEdit('Delete keys', (d) => deleteKeys(d, new Set([ids()[1]]))));
    expect(keys().map((k) => k.t)).toEqual([0, 24]);
    expect(shapeProgress(keys(), 24)).toBe(1);
  });
});
