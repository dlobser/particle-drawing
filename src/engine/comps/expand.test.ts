import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { DocStore, createDocument, newId, setKey, setProperty, type PDDocument, type Stroke } from '../../core';
import { markStructureChanged } from '../../core/lookup';
import { addClip, createClip, createCompLayer, findComp, newComp, switchComp } from '../../core/comps';
import { evaluateComp, evaluateScene, type EvaluatedScene } from '../evaluate';
import { BakeCache } from '../bake/cache';
import { bakeStroke } from '../bake/bakeStroke';
import { S_COLOR, S_OPACITY } from '../bake/layout';
import { StrokeParamTable, paramExtensions, registerParamExtension } from '../reveal/table';
import { STROKE_PARAM_FLOATS } from '../reveal/params';
import { clipResolution, expandClips, mergeByLayer, renderClipScene } from './expand';
import { clipSourceOf, extensionSource, instanceBaseId, instanceChain, instanceId, renderInstanceId, type ClipSource } from './instances';

function strokeOn(doc: PDDocument, layerIndex = 0, extra: Partial<Stroke> = {}): Stroke {
  const s: Stroke = {
    id: newId('k'), kind: 'ink', surface: doc.nodes.find((n) => n.type === 'surface')!.id, look: doc.looks[0].id, color: [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed: false, count: 2, points: [0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 0, 100, 0, 0, 100, 0, 0] },
    channels: {},
    ...extra,
  };
  doc.strokes.push(s);
  doc.layers[layerIndex].drawings[0].strokes.push(s.id);
  markStructureChanged(doc);
  return s;
}

const close = (a: ArrayLike<number>, b: ArrayLike<number>, eps = 1e-4) => Array.from(a).every((x, i) => Math.abs(x - b[i]) < eps);
const ctxOf = (doc: PDDocument, scene: EvaluatedScene) => ({ doc, scene, time: scene.time, frame: scene.frame });

/** Main comp (open) with a stroke on layer 0; comp Inner (20 frames) with one stroke whose colour and x are keyed 0..10. */
function setup() {
  const doc = createDocument({ frames: 100 });
  const store = new DocStore(doc);
  const main = doc.openComp!;
  const below = strokeOn(doc);
  const nc = newComp({ name: 'Inner', frames: 20 });
  store.execute(nc);
  const inner = nc.result!.id;
  store.execute(switchComp(inner));
  const s = strokeOn(doc);
  store.execute(setKey(s.id, 'color.0', 0, 0));
  store.execute(setKey(s.id, 'color.0', 10, 1));
  store.execute(setKey(s.id, 'transform.t.0', 0, 0));
  store.execute(setKey(s.id, 'transform.t.0', 10, 100));
  store.execute(switchComp(main));
  return { doc, store, main, inner, s, below };
}

function expanded(doc: PDDocument, t: number): EvaluatedScene {
  const scene = evaluateScene(doc, t);
  expandClips(scene, doc);
  return scene;
}

describe('clip instance ids', () => {
  it('derive per clip, nest inner first, and give the source id back', () => {
    expect(instanceId('k1', 'clpA')).toBe('k1~cclpA');
    expect(instanceId(instanceId('k1', 'clpA'), 'clpB')).toBe('k1~cclpA~cclpB');
    expect(renderInstanceId('k1~e2', 'clpR')).toBe('k1~e2~rclpR');
    expect(instanceBaseId('k1~cclpA~cclpB')).toBe('k1');
    expect(instanceBaseId('k1~e2~cclpA')).toBe('k1~e2');
    expect(instanceBaseId('k1~e2')).toBe('k1~e2');
  });

  it('merges comp layer instances at their place in the layer order', () => {
    const es = (id: string, layerIndex: number) => ({ stroke: { id } as Stroke, layerIndex }) as EvaluatedScene['strokes'][number];
    const out = mergeByLayer([es('a', 0), es('b', 0), es('c', 3)], new Map([[1, [es('x', 1)]], [5, [es('y', 5)]]]));
    expect(out.map((e) => e.stroke.id)).toEqual(['a', 'b', 'x', 'c', 'y']);
  });
});

describe('expandClips: scene clips', () => {
  it('does nothing for projects without clips', () => {
    const doc = createDocument();
    strokeOn(doc);
    const scene = evaluateScene(doc, 0);
    const before = scene.strokes.slice();
    expandClips(scene, doc);
    expect(scene.strokes).toEqual(before);
    expect(scene.clipRenders).toBeUndefined();
  });

  it('adds the inner strokes as instances on the comp layer, placed, with the inner context and comp layer opacity', () => {
    const { doc, store, inner, s, below } = setup();
    const add = addClip({ comp: inner, start: 0, length: 50, fields: { srcIn: 5, transform: { t: [10, 20, 0], r: [0, 0, 0], s: [2, 2, 2], order: 'XYZ' }, opacity: 0.5 } });
    store.execute(add);
    const clip = add.result!.clip;
    // a drawing layer above the comp layer
    doc.layers.push({ id: newId('L'), name: 'Top', visible: true, opacity: 1, drawings: [{ id: newId('d'), start: 0, length: 100, strokes: [] }] });
    const top = strokeOn(doc, doc.layers.length - 1);

    const scene = expanded(doc, 0);
    expect(scene.strokes.map((e) => e.stroke.id)).toEqual([below.id, instanceId(s.id, clip.id), top.id]);
    const es = scene.strokes[1];
    const entry = scene.clips![0];
    expect(es.layerIndex).toBe(entry.layerIndex);
    expect(es.layer.id).toBe(add.result!.layerId);
    expect(es.layer.opacity).toBeCloseTo(0.5);
    const src = clipSourceOf(es.stroke)!;
    expect(src).toMatchObject({ clipId: clip.id, compId: inner, layerId: add.result!.layerId, fade: 1 });
    expect(src.es.stroke.id).toBe(s.id);
    expect(src.ctx.time).toBe(5);
    const innerScene = evaluateComp(doc, inner, 5)!;
    const innerEs = innerScene.strokes.find((e) => e.stroke.id === s.id)!;
    expect(close(es.model, mat4.multiply(mat4.create(), entry.matrix, innerEs.model))).toBe(true);
    // inner keyed values at the inner time
    expect(src.es.stroke.color[0]).toBeCloseTo(innerEs.stroke.color[0]);
    // the document is untouched
    expect(doc.strokes.some((x) => x.id.includes('~'))).toBe(false);
  });

  it('retimes to fractional inner times (keys interpolate) and two clips of one comp coexist with their own times and bakes', () => {
    const { doc, store, inner, s } = setup();
    const a = addClip({ comp: inner, start: 0, length: 40, fields: { speed: 0.5 } });
    store.execute(a);
    const b = addClip({ comp: inner, start: 0, length: 40, fields: { srcIn: 8 } });
    store.execute(b);
    expect(b.result!.layerId).not.toBe(a.result!.layerId);
    const scene = expanded(doc, 3);
    const ia = scene.strokes.find((e) => e.stroke.id === instanceId(s.id, a.result!.clip.id))!;
    const ib = scene.strokes.find((e) => e.stroke.id === instanceId(s.id, b.result!.clip.id))!;
    expect(clipSourceOf(ia.stroke)!.ctx.time).toBe(1.5);
    expect(clipSourceOf(ib.stroke)!.ctx.time).toBe(11);
    const at = (t: number) => evaluateComp(doc, inner, t)!.strokes.find((e) => e.stroke.id === s.id)!.model;
    expect(close(ia.model, at(1.5))).toBe(true);
    expect(close(ia.model, at(1))).toBe(false);

    // bake cache: one entry per instance, each baked in its own comp at its own inner time (keyed colour)
    const cache = new BakeCache();
    const ctx = ctxOf(doc, scene);
    const ea = cache.get(ia, ctx);
    const eb = cache.get(ib, ctx);
    expect(ea).not.toBe(eb);
    expect(ea.baked.data[S_COLOR]).toBeCloseTo(bakeStroke(clipSourceOf(ia.stroke)!.es.stroke).data[S_COLOR], 5);
    expect(eb.baked.data[S_COLOR]).toBeCloseTo(bakeStroke(clipSourceOf(ib.stroke)!.es.stroke).data[S_COLOR], 5);
    expect(ea.baked.data[S_COLOR]).not.toBeCloseTo(eb.baked.data[S_COLOR], 3);
    // no re-bake while nothing changes; the keyed colour re-bakes when the inner time moves
    expect(cache.get(ia, ctx).version).toBe(ea.version);
    const later = expanded(doc, 5);
    const ia2 = later.strokes.find((e) => e.stroke.id === ia.stroke.id)!;
    const v = ea.version;
    expect(cache.get(ia2, ctxOf(doc, later)).version).toBe(v + 1);
    // invalidating the source stroke marks its instances
    cache.invalidate([s.id]);
    expect(cache.get(ia2, ctxOf(doc, later)).version).toBe(v + 2);
  });

  it('frame-by-frame inner drawings hold between frames', () => {
    const { doc, store, inner, s } = setup();
    store.execute(switchComp(inner));
    const L = doc.layers[0];
    L.drawings[0].length = 1;
    L.drawings.push({ id: newId('d'), start: 1, length: 19, strokes: [] });
    const s2 = strokeOn(doc);
    L.drawings[0].strokes = [s.id];
    L.drawings[1].strokes = [s2.id];
    doc.layers[0].drawings[0].strokes = [s.id];
    store.execute(switchComp(doc.comps!.find((c) => c.id !== inner)!.id));
    const add = addClip({ comp: inner, start: 0, length: 40, fields: { speed: 0.25 } });
    store.execute(add);
    const ids = (t: number) => expanded(doc, t).strokes.filter((e) => clipSourceOf(e.stroke)).map((e) => clipSourceOf(e.stroke)!.es.stroke.id);
    expect(ids(2)).toEqual([s.id]); // inner 0.5: still the first drawing
    expect(ids(4)).toEqual([s2.id]); // inner 1
  });

  it('nests: ids carry both clips, matrices compose, inner clip opacity fades the samples', () => {
    const { doc, store, main, inner, s } = setup();
    const nb = newComp({ name: 'Middle', frames: 30 });
    store.execute(nb);
    const middle = nb.result!.id;
    store.execute(switchComp(middle));
    const ai = addClip({ comp: inner, start: 0, length: 30, fields: { opacity: 0.5, transform: { t: [5, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' } } });
    store.execute(ai);
    store.execute(switchComp(main));
    const am = addClip({ comp: middle, start: 0, length: 30, fields: { transform: { t: [0, 7, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' } } });
    store.execute(am);
    const scene = expanded(doc, 2);
    const id = instanceId(instanceId(s.id, ai.result!.clip.id), am.result!.clip.id);
    const es = scene.strokes.find((e) => e.stroke.id === id)!;
    expect(es).toBeDefined();
    const src = clipSourceOf(es.stroke)!;
    expect(src.clipId).toBe(am.result!.clip.id);
    expect(src.fade).toBeCloseTo(0.5);
    const chain = instanceChain(es, ctxOf(doc, scene));
    expect(chain.levels).toHaveLength(2);
    expect(chain.source.stroke.id).toBe(s.id);
    const leaf = evaluateComp(doc, inner, 2)!.strokes.find((e) => e.stroke.id === s.id)!.model;
    const expect3 = [leaf[12] + 5, leaf[13] + 7, leaf[14]];
    expect(close([es.model[12], es.model[13], es.model[14]], expect3)).toBe(true);
    const e = new BakeCache().get(es, ctxOf(doc, scene));
    expect(e.baked.data[S_OPACITY]).toBeCloseTo(bakeStroke(chain.source.stroke).data[S_OPACITY] * 0.5, 5);
  });

  it('stops at a cycle in a hand-edited file', () => {
    const { doc, store, main, inner } = setup();
    store.execute(addClip({ comp: inner, start: 0, length: 30 }));
    // inner places main (canPlaceComp would refuse this)
    const entry = findComp(doc, inner)!;
    const layer = createCompLayer();
    layer.clips.push(createClip(main, 0, 30));
    entry.layers!.push(layer);
    const scene = expanded(doc, 1);
    expect(scene.strokes.length).toBeLessThan(10);
  });
});

describe('expandClips: render clips', () => {
  it('lists render clips with the inner scene; render clips inside scene clips come up placed and keyed by path', () => {
    const { doc, store, main, inner, s } = setup();
    const r = addClip({ comp: inner, start: 0, length: 30 });
    store.execute(r);
    store.execute(setProperty(r.result!.clip.id, 'mode', 'render'));
    let scene = expanded(doc, 3);
    expect(scene.strokes.some((e) => clipSourceOf(e.stroke))).toBe(false);
    expect(scene.clipRenders).toHaveLength(1);
    expect(scene.clipRenders![0]).toMatchObject({ clipId: r.result!.clip.id, compId: inner, innerTime: 3, key: r.result!.clip.id, before: null, tint: 1 });
    expect(scene.clipRenders![0].scene.strokes.map((e) => e.stroke.id)).toEqual([s.id]);

    // the render scene: same-comp instances with their own ids
    const rs = renderClipScene(scene.clipRenders![0]);
    expect(rs.strokes.map((e) => e.stroke.id)).toEqual([renderInstanceId(s.id, r.result!.clip.id)]);
    expect((rs.strokes[0].stroke.__clip as ClipSource).sameComp).toBe(true);
    expect(new BakeCache().get(rs.strokes[0], ctxOf(scene.clipRenders![0].view, rs)).baked.count).toBeGreaterThan(0);

    // render-in-scene: Middle holds the render clip, main shows Middle as a scene clip
    const nb = newComp({ name: 'Middle', frames: 30 });
    store.execute(nb);
    const middle = nb.result!.id;
    store.execute(switchComp(middle));
    const keep = strokeOn(doc); // a Middle stroke under the render clip's layer
    const ri = addClip({ comp: inner, start: 0, length: 30, fields: { mode: 'render', opacity: 0.25 } });
    store.execute(ri);
    const over = doc.layers.push({ id: newId('L'), name: 'Over', visible: true, opacity: 1, drawings: [{ id: newId('d'), start: 0, length: 30, strokes: [] }] });
    const above = strokeOn(doc, over - 1);
    store.execute(switchComp(main));
    const am = addClip({ comp: middle, start: 0, length: 30, fields: { transform: { t: [3, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' } } });
    store.execute(am);
    scene = expanded(doc, 2);
    const nested = scene.clipRenders!.find((x) => x.clipId === ri.result!.clip.id)!;
    expect(nested.key).toBe(`${ri.result!.clip.id}~${am.result!.clip.id}`);
    expect(nested.pickClipId).toBe(am.result!.clip.id);
    expect(nested.layerIndex).toBe(scene.clips!.find((c) => c.clip.id === am.result!.clip.id)!.layerIndex);
    expect(nested.tint).toBeCloseTo(0.25);
    expect(nested.before).toBe(instanceId(above.id, am.result!.clip.id));
    expect(nested.matrix[12]).toBeCloseTo(3);
    expect(scene.strokes.some((e) => e.stroke.id === instanceId(keep.id, am.result!.clip.id))).toBe(true);
  });
});

describe('render clip resolution', () => {
  const size = { frameW: 1000, frameH: 500, canvasW: 1000, canvasH: 500 };
  it('is canvas px per inner px rounded up to a power of two, clamped', () => {
    expect(clipResolution(mat4.create(), size, 1000, 500, false)).toBe(1);
    expect(clipResolution(mat4.fromScaling(mat4.create(), [0.5, 0.5, 1]), size, 1000, 500, false)).toBe(0.5);
    expect(clipResolution(mat4.fromScaling(mat4.create(), [0.3, 0.3, 1]), size, 1000, 500, false)).toBe(0.5);
    expect(clipResolution(mat4.fromScaling(mat4.create(), [3, 3, 1]), size, 1000, 500, false)).toBe(2);
    expect(clipResolution(mat4.fromScaling(mat4.create(), [3, 3, 1]), size, 1000, 500, true)).toBe(4);
    // behind the camera: 1
    const behind = mat4.create();
    behind[15] = -1;
    expect(clipResolution(behind, size, 1000, 500, false)).toBe(1);
  });
});

describe('parameter extensions of instances', () => {
  it('pack from the stroke each extension names', () => {
    const marks = new WeakMap<Stroke, number>();
    registerParamExtension({ id: 'testScope', instanceScope: 'view', needsSlot: (s) => marks.has(s), pack: (t, slot, s) => (t.data[slot * STROKE_PARAM_FLOATS + STROKE_PARAM_FLOATS - 1] = marks.get(s)!) });
    try {
      const src = { id: 'a', reveal: undefined } as unknown as Stroke;
      const drawn = { id: 'a~cX' } as Stroke;
      marks.set(drawn, 7);
      const chain = { source: { stroke: src }, ctx: {}, levels: [{ es: { stroke: drawn }, ctx: {}, src: {} }] } as unknown as Parameters<typeof extensionSource>[0];
      const pick = extensionSource(chain);
      expect(pick({ id: 'testScope', instanceScope: 'view', needsSlot: () => true })).toBe(drawn);
      expect(pick({ id: 'other', needsSlot: () => true })).toBe(src);
      // 'both': the source first, else the levels
      expect(pick({ id: 'forces', needsSlot: (s) => s === drawn })).toBe(drawn);
      expect(pick({ id: 'forces', needsSlot: () => true })).toBe(src);
      const table = new StrokeParamTable();
      table.begin();
      const slot = table.add(src, 10, 0, pick);
      expect(slot).toBeGreaterThan(0);
      expect(table.data[slot * STROKE_PARAM_FLOATS + STROKE_PARAM_FLOATS - 1]).toBe(7);
      expect(table.add(src, 10, 0)).toBe(0);
    } finally {
      paramExtensions.splice(paramExtensions.findIndex((e) => e.id === 'testScope'), 1);
    }
  });
});
