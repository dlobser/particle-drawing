/**
 * Keyed stroke transforms (owner report: "keyed the transform of a stroke, set a key in between, it did
 * not interpolate properly, and the keys are not editable in the Curves tab").
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDocument, getProperty, resolveProperty, type Stroke, type Transform } from '../../core';
import { evaluateScene } from '../../engine/evaluate';
import { getTranslation } from '../../engine/scene/xform';
import type { GizmoCallbacks } from '../gizmo/Gizmo';
import { selectionGizmo, transformOf, writeTransforms } from '../gizmo/selectionGizmo';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { graphCurves, keyGraphValue, valueRange } from './curveData';
import { displayValue, editKeyable, entriesFor, keyProperty, setKeysCommand } from './keying';
import { useKeys } from './keyStore';
import { buildRows } from './model';

const T = () => getProperty('stroke', 'transform.t')!;
const R = () => getProperty('stroke', 'transform.r')!;

function setup(withTransform = true) {
  const doc = createDocument({ fps: 24, frames: 48 });
  const s: Stroke = {
    id: 's1', kind: 'ink', surface: doc.nodes[1].id, look: doc.looks[0].id, color: [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed: false, count: 2, points: [0, 0, 0, 0, 0, 0, 30, 0, 0, 100, 0, 0, 70, 0, 0, 100, 0, 0] },
    channels: { width: { keys: [[0, 8], [1, 8]] } },
    ...(withTransform ? { transform: { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' } as Transform } : {}),
  };
  doc.strokes.push(s);
  doc.layers[0].drawings[0].strokes.push(s.id);
  doc.layers[0].drawings[0].length = 48;
  docStore.replaceDocument(doc);
  useEditor.setState({ frame: 0, selection: ['s1'] });
  useKeys.setState({ pending: new Map(), autoKey: false, autoKeyAll: false, selected: new Set() });
}
const go = (f: number) => useEditor.getState().setFrame(f);
const tf = () => docStore.doc.strokes[0].transform as Transform | undefined;
/** Where the stroke is drawn at frame f (translation of its model matrix). */
const posAt = (f: number) => {
  const sc = evaluateScene(docStore.doc, f);
  return getTranslation(sc.strokeModel!(sc.strokeById!.get('s1')!) as never) as number[];
};
const shownT = () => displayValue('s1', 'transform.t', T(), tf()?.t ?? [0, 0, 0], useEditor.getState().frame) as number[];
const keyT = () => keyProperty('s1', 'transform.t', T(), tf()?.t ?? [0, 0, 0]);
const tx = () => docStore.doc.tracks.find((t) => t.path === 'transform.t.0')!;
/** A manipulator move by dx along X, the way the selection gizmo applies it (pointer-down transform + offset). */
function gizmoMove(dx: number) {
  const cb = (selectionGizmo as unknown as { cb: GizmoCallbacks }).cb;
  const start = transformOf({ kind: 'stroke', obj: docStore.doc.strokes[0] });
  cb.begin('Move');
  for (const f of [0.5, 1]) cb.update({ ...start, t: [start.t[0] + dx * f, start.t[1], start.t[2]] }, new Float32Array(16) as never);
  cb.end();
}

beforeEach(() => setup());

describe('stroke transform properties', () => {
  it('are registered (so every key UI resolves them like node transforms)', () => {
    expect(resolveProperty(docStore.doc, 's1', 'transform.t')?.def?.type).toBe('vec3');
    expect(resolveProperty(docStore.doc, 's1', 'transform.r')?.def?.unit).toBe('deg');
    expect(getProperty('stroke', 'transform.s')?.default).toEqual([1, 1, 1]);
  });

  it('are listed and graphable by the Curves tab, with the value axis framing their keys', () => {
    keyT();
    go(24);
    editKeyable('s1', 'transform.t', T(), [300, 0, 0], 'commit');
    keyT();
    const rows = buildRows(docStore.doc, { objects: ['s1'], collapsed: new Set(), filter: '' });
    expect(rows.map((r) => r.label)).toEqual(['Summary', 'Stroke 1', 'Transform', 'Position', 'X', 'Y', 'Z']);
    const curves = graphCurves(rows.filter((r) => r.track), new Set());
    expect(curves.map((c) => c.track.path)).toEqual(['transform.t.0', 'transform.t.1', 'transform.t.2']);
    expect(keyGraphValue(curves[0], 1)).toBe(300);
    expect(valueRange(curves)).toEqual([0, 300]);
  });
});

describe('keying a stroke transform', () => {
  function twoKeys() {
    keyT();
    go(24);
    editKeyable('s1', 'transform.t', T(), [100, 0, 0], 'commit'); // pending (between keys? no: past the last key)
    keyT();
    expect(tx().keys.map((k) => [k.t, k.v])).toEqual([[0, 0], [24, 100]]);
  }

  it('a key set in between holds the interpolated value; the motion stays (apart from the new smooth tangent)', () => {
    twoKeys();
    const before = [6, 12, 18].map((f) => posAt(f)[0]);
    go(12);
    const shown = shownT()[0];
    expect(shown).toBeCloseTo(before[1], 9);
    keyT();
    expect(tx().keys.map((k) => k.t)).toEqual([0, 12, 24]);
    expect(tx().keys[1].v).toBeCloseTo(shown, 9);
    expect(posAt(12)[0]).toBeCloseTo(before[1], 9);
    for (const [i, f] of [6, 18].entries()) expect(Math.abs(posAt(f)[0] - before[i * 2])).toBeLessThan(4); // smooth key: tangent only
    // change the value at 12 and key: the curve goes through 0 -> 80 -> 100, increasing (no overshoot)
    editKeyable('s1', 'transform.t', T(), [80, 0, 0], 'commit');
    keyT();
    expect(posAt(12)[0]).toBeCloseTo(80, 9);
    let prev = -Infinity;
    for (let f = 0; f <= 24; f++) {
      const x = posAt(f)[0];
      expect(x).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(x).toBeLessThanOrEqual(100 + 1e-9);
      prev = x;
    }
  });

  it('a partly keyed transform (only Position, stroke without a transform) evaluates with identity for the rest', () => {
    setup(false);
    // like Key position (Shift+W): component tracks only, no transform on the stroke
    docStore.execute(setKeysCommand([...entriesFor('s1', 'transform.t', T(), [0, 0, 0], 0), ...entriesFor('s1', 'transform.t', T(), [50, 10, 0], 10)]));
    expect(posAt(10)).toEqual([50, 10, 0]);
    expect(posAt(5).every(Number.isFinite)).toBe(true);
    // only the X component keyed
    setup(false);
    docStore.execute(setKeysCommand([{ target: 's1', path: 'transform.t.0', t: 0, v: 20 }]));
    expect(posAt(0)).toEqual([20, 0, 0]);
  });

  it('editing one part of a stroke without a transform writes a whole transform', () => {
    setup(false);
    editKeyable('s1', 'transform.r', R(), [0, 0, 45], 'commit');
    expect(docStore.doc.strokes[0].transform).toEqual({ t: [0, 0, 0], r: [0, 0, 45], s: [1, 1, 1], order: 'XYZ' });
  });
});

describe('the manipulator on a keyed stroke', () => {
  function keyed() {
    keyT();
    go(24);
    editKeyable('s1', 'transform.t', T(), [100, 0, 0], 'commit');
    keyT();
  }

  it('between keys, auto key off: pending at the shown value + offset, no jump, base untouched; key button keys it', () => {
    keyed();
    go(12);
    const x12 = posAt(12)[0];
    gizmoMove(10);
    expect(tf()!.t).toEqual([0, 0, 0]);
    expect(tx().keys.length).toBe(2);
    expect(shownT()[0]).toBeCloseTo(x12 + 10, 9);
    expect(posAt(12)[0]).toBeCloseTo(x12 + 10, 9); // the pending edit renders at this frame
    keyT();
    expect(tx().keys.map((k) => k.t)).toEqual([0, 12, 24]);
    expect(tx().keys[1].v).toBeCloseTo(x12 + 10, 9);
    expect(useKeys.getState().pending.size).toBe(0);
  });

  it('between keys, auto key on: a key at the shown value + offset; one undo step', () => {
    keyed();
    useKeys.getState().set({ autoKey: true });
    go(12);
    const x12 = posAt(12)[0];
    gizmoMove(10);
    expect(tx().keys.map((k) => k.t)).toEqual([0, 12, 24]);
    expect(tx().keys[1].v).toBeCloseTo(x12 + 10, 9);
    expect(tf()!.t).toEqual([0, 0, 0]);
    docStore.undo();
    expect(tx().keys.map((k) => k.t)).toEqual([0, 24]);
  });

  it('on a key frame (auto key off): the edit changes that key', () => {
    keyed();
    go(24);
    gizmoMove(-30);
    expect(tx().keys.map((k) => [k.t, k.v])).toEqual([[0, 0], [24, 70]]);
    expect(useKeys.getState().pending.size).toBe(0);
    docStore.undo();
    expect(tx().keys.map((k) => [k.t, k.v])).toEqual([[0, 0], [24, 100]]);
  });

  it('a stroke without a base transform, keyed with Key position: the drag starts from the keyed value', () => {
    setup(false);
    docStore.execute(setKeysCommand([...entriesFor('s1', 'transform.t', T(), [0, 0, 0], 0), ...entriesFor('s1', 'transform.t', T(), [100, 0, 0], 24)]));
    go(12);
    const x12 = posAt(12)[0];
    gizmoMove(5);
    expect(posAt(12)[0]).toBeCloseTo(x12 + 5, 9);
    // rotation / scale are not animated: plain edits as a whole transform
    expect(tf()?.s).toEqual([1, 1, 1]);
  });

  it('writeTransforms on an unkeyed stroke still writes its transform directly', () => {
    writeTransforms([{ id: 's1', t: { t: [5, 6, 7], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' } }]);
    expect(tf()!.t).toEqual([5, 6, 7]);
  });
});
