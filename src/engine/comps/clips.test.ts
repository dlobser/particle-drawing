import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { DocStore, createDocument, newId, setKey, setProperty, type PDDocument, type Stroke } from '../../core';
import { addClip, newComp, precompose } from '../../core/comps';
import { evaluateComp, evaluateScene } from '../evaluate';
import { clipMatrix } from './clips';
import { transformPoint } from '../scene/xform';

function strokeOn(doc: PDDocument, layerIndex = 0, extra: Partial<Stroke> = {}): Stroke {
  const s: Stroke = {
    id: newId('k'), kind: 'ink', surface: doc.nodes.find((n) => n.type === 'surface')!.id, look: doc.looks[0].id, color: [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed: false, count: 2, points: [0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 0, 100, 0, 0, 100, 0, 0] },
    channels: {},
    ...extra,
  };
  doc.strokes.push(s);
  doc.layers[layerIndex].drawings[0].strokes.push(s.id);
  return s;
}

const close = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from(a).every((x, i) => Math.abs(x - b[i]) < 1e-6);

describe('clip matrix', () => {
  it('places the anchor at the position, rotates and scales around it', () => {
    const m = clipMatrix({ transform: { t: [100, 50, 0], r: [0, 0, 90], s: [2, 2, 2], order: 'XYZ' }, anchor: [10, 0, 0] });
    expect(transformPoint(m, [10, 0, 0]).map((x) => Math.round(x))).toEqual([100, 50, 0]);
    expect(transformPoint(m, [11, 0, 0]).map((x) => Math.round(x))).toEqual([100, 52, 0]);
    const parent = mat4.fromTranslation(mat4.create(), [0, 0, -5]);
    expect(transformPoint(clipMatrix({ transform: { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' }, anchor: [0, 0, 0] }, parent), [1, 2, 3])).toEqual([1, 2, -2]);
  });
});

describe('scene.clips and evaluateComp', () => {
  it('lists active clips with inner time, keyed transform and opacity; nothing for plain projects', () => {
    const doc = createDocument({ frames: 100 });
    expect(evaluateScene(doc, 0).clips).toEqual([]);
    const store = new DocStore(doc);
    const nc = newComp({ name: 'Inner', frames: 20 });
    store.execute(nc);
    const add = addClip({ comp: nc.result!.id, start: 10, length: 30, fields: { speed: 2, loop: 'loop' } });
    store.execute(add);
    const id = add.result!.clip.id;
    store.execute(setKey(id, 'opacity', 10, 0));
    store.execute(setKey(id, 'opacity', 20, 1));
    store.execute(setKey(id, 'transform.t.0', 10, 0));
    store.execute(setKey(id, 'transform.t.0', 20, 40));
    store.execute(setProperty(id, 'mode', 'render'));

    expect(evaluateScene(doc, 9).clips).toEqual([]);
    const at = evaluateScene(doc, 15).clips!;
    expect(at).toHaveLength(1);
    expect(at[0]).toMatchObject({ compId: nc.result!.id, innerTime: 10, mode: 'render', layerIndex: 1 });
    expect(at[0].opacity).toBeCloseTo(0.5);
    expect(at[0].matrix[12]).toBeCloseTo(20);
    // speed 2 over 10 frames reaches inner frame 20 = the comp's length: loops to 0
    expect(evaluateScene(doc, 20).clips![0].innerTime).toBe(0);
    // the document clip itself is untouched by evaluation
    expect(doc.layers[1].clips).toBeDefined();
  });

  it('evaluateComp evaluates a closed comp with its own layers and timeline', () => {
    const doc = createDocument({ frames: 100 });
    const store = new DocStore(doc);
    const nc = newComp({ name: 'Inner', frames: 20 });
    store.execute(nc);
    const inner = nc.result!;
    const view = { ...doc, nodes: inner.nodes!, layers: inner.layers!, strokes: [] as Stroke[] } as PDDocument;
    const s = strokeOn(view);
    inner.strokes!.push(s);
    expect(evaluateScene(doc, 0).strokes).toHaveLength(0);
    const sc = evaluateComp(doc, inner.id, 0)!;
    expect(sc.strokes.map((e) => e.stroke.id)).toEqual([s.id]);
    expect(sc.settings.frames).toBe(20);
    expect(sc.camera?.node.id).toBe(inner.nodes!.find((n) => n.type === 'camera')!.id);
    expect(evaluateComp(doc, doc.openComp!, 0)!.strokes).toHaveLength(0);
    expect(evaluateComp(doc, 'nope', 0)).toBeUndefined();
  });

  it('precompose keeps every stroke where it was (clip matrix x inner model = old model)', () => {
    const doc = createDocument({ frames: 24 });
    const store = new DocStore(doc);
    const group = { id: newId('n'), type: 'group', name: 'G', parent: null, transform: { t: [5, 7, 0], r: [0, 30, 0], s: [1, 2, 1], order: 'XYZ' } } as PDDocument['nodes'][number];
    doc.nodes.push(group);
    doc.layers.push({ id: newId('L'), name: 'Fx', visible: true, opacity: 1, drawings: [{ id: newId('d'), start: 0, length: 24, strokes: [] }] });
    const a = strokeOn(doc, 1, { group: group.id, transform: { t: [1, 2, 3], r: [0, 0, 10], s: [1, 1, 1], order: 'XYZ' } });
    const home = doc.nodes.find((n) => n.type === 'surface')!;
    store.execute(setKey(home.id, 'transform.t.1', 0, 0));
    store.execute(setKey(home.id, 'transform.t.1', 23, 30));
    const before = [0, 11.5, 23].map((t) => evaluateScene(doc, t).strokes.find((e) => e.stroke.id === a.id)!.model);

    const cmd = precompose([doc.layers[1].id]);
    store.execute(cmd);
    [0, 11.5, 23].forEach((t, i) => {
      const parent = evaluateScene(doc, t);
      expect(parent.strokes.some((e) => e.stroke.id === a.id)).toBe(false);
      const c = parent.clips![0];
      expect(c.innerTime).toBe(t);
      const inner = evaluateComp(doc, c.compId, c.innerTime)!;
      const es = inner.strokes.find((e) => e.stroke.id === a.id)!;
      expect(close(mat4.multiply(mat4.create(), c.matrix, es.model), before[i])).toBe(true);
    });
  });
});
