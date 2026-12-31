import { describe, expect, it } from 'vitest';
import {
  DocStore, addStroke, createDocument, findById, loadDocument, newId, parseDocument, readProperty, resolveProperty, serializeDocument,
  setKey, setProperty, type Clip, type CompLayer, type PDDocument, type Stroke,
} from '../index';
import {
  addClip, canDeleteComp, canPlaceComp, clipActiveAt, clipAt, clipInnerTime, compFrames, compLayers, compSettings,
  compUsers, compUses, compUsesDeep, compView, compsInDependencyOrder, createClip, createCompLayer, deleteClips, deleteComp, duplicateClip,
  duplicateComp, ensureComps, findClip, findComp, isCompLayer, listComps, moveClip, nearestFreeStart, newComp, openCompIn, precompose,
  renameComp, rootDocument, setClipRemap, setClipSpeed, setMainComp, splitClip, stretchClip, switchComp, trimClip, viewedCompId,
  wrapInnerTime, CompOpError, collectIds, remapIds,
} from './index';

const makeStroke = (surface: string, extra: Partial<Stroke> = {}): Stroke => ({
  id: newId('k'), kind: 'ink', surface, look: '', color: [0, 0, 0, 1], seed: 7,
  curve: { type: 'bezier', closed: false, count: 2, points: [0, 0, 0, 0, 0, 0, 10, 0, 0, 30, 0, 0, 20, 0, 0, 30, 0, 0] },
  channels: {},
  ...extra,
});

const clip = (fields: Partial<Clip> = {}): Clip => createClip('cmpX', 10, 20, fields);

/** A project with a second comp "Inner" (30 frames) and an empty open comp. */
function setup() {
  const doc = createDocument({ frames: 100 });
  const store = new DocStore(doc);
  const cmd = newComp({ name: 'Inner', frames: 30 });
  store.execute(cmd);
  return { doc, store, inner: cmd.result!.id, main: doc.openComp! };
}

const json = (d: PDDocument) => JSON.parse(JSON.stringify(d));

describe('clip time', () => {
  it('maps forward with speed and source in-point', () => {
    const c = clip({ srcIn: 5, speed: 2 });
    expect(clipInnerTime(c, 10, 1000)).toBe(5);
    expect(clipInnerTime(c, 12.5, 1000)).toBe(10);
  });

  it('reverses as the mirror of forward on whole frames (flag or negative speed)', () => {
    const fwd = clip({ srcIn: 3, length: 4 });
    const rev = clip({ srcIn: 3, length: 4, reverse: true });
    const neg = clip({ srcIn: 3, length: 4, speed: -1 });
    const f = [10, 11, 12, 13].map((t) => clipInnerTime(fwd, t, 100));
    expect(f).toEqual([3, 4, 5, 6]);
    expect([10, 11, 12, 13].map((t) => clipInnerTime(rev, t, 100))).toEqual([6, 5, 4, 3]);
    expect([10, 11, 12, 13].map((t) => clipInnerTime(neg, t, 100))).toEqual([6, 5, 4, 3]);
    // negative speed and the flag cancel out
    expect(clipInnerTime(clip({ speed: -1, reverse: true }), 11, 100)).toBe(1);
  });

  it('wraps by loop mode', () => {
    expect(wrapInnerTime(12, 10, 'none')).toBe(12);
    expect(wrapInnerTime(12, 10, 'hold')).toBe(9);
    expect(wrapInnerTime(-3, 10, 'hold')).toBe(0);
    expect(wrapInnerTime(12.5, 10, 'loop')).toBeCloseTo(2.5);
    expect(wrapInnerTime(-1, 10, 'loop')).toBe(9);
    // ping-pong over 0..9: 9 -> 10 is 8, 18 is 0
    expect([8, 9, 10, 11, 18, 19].map((x) => wrapInnerTime(x, 10, 'pingpong'))).toEqual([8, 9, 8, 7, 0, 1]);
    expect(wrapInnerTime(5, 1, 'pingpong')).toBe(0);
  });

  it('freeze and time remap take over the linear mapping', () => {
    expect(clipInnerTime(clip({ freeze: true, freezeFrame: 7 }), 25, 100)).toBe(7);
    expect(clipInnerTime(clip({ remap: true, remapTime: 4.25 }), 25, 100)).toBe(4.25);
    // the loop mode still applies to a remapped time
    expect(clipInnerTime(clip({ remap: true, remapTime: 14, loop: 'loop' }), 25, 10)).toBe(4);
  });

  it('is active for start <= t < end and visible', () => {
    const c = clip();
    expect([9.99, 10, 29.5, 30].map((t) => clipActiveAt(c, t))).toEqual([false, true, true, false]);
    expect(clipActiveAt(clip({ visible: false }), 15)).toBe(false);
    const layer = createCompLayer();
    layer.clips.push(c, createClip('cmpX', 40, 5));
    expect(clipAt(layer, 41)?.start).toBe(40);
    expect(clipAt(layer, 35)).toBeUndefined();
  });
});

describe('comps model', () => {
  it('new documents are one comp, open and main', () => {
    const doc = createDocument();
    expect(doc.comps).toHaveLength(1);
    expect(doc.openComp).toBe(doc.comps![0].id);
    expect(doc.mainComp).toBe(doc.openComp);
    expect(listComps(doc)).toEqual([{ id: doc.openComp, name: 'Main', open: true, main: true }]);
  });

  it('migrates a 1.0 file to one comp with its content untouched', () => {
    const old = json(createDocument());
    delete old.comps;
    delete old.openComp;
    delete old.mainComp;
    old.version = '1.0';
    const doc = loadDocument(old);
    expect(doc.version).toBe('1.1');
    expect(doc.comps).toHaveLength(1);
    expect(doc.openComp).toBe(doc.comps![0].id);
    expect(doc.layers).toHaveLength(1);
  });

  it('keeps comps, comp layers and clips through save / load (unknown fields too)', () => {
    const { doc, store, inner } = setup();
    store.execute(addClip({ comp: inner, start: 5, fields: { mode: 'render', futureClipField: 3 } as Partial<Clip> }));
    (findComp(doc, inner) as Record<string, unknown>).futureCompField = 'x';
    const back = parseDocument(serializeDocument(doc));
    expect(back.comps!.map((c) => c.name)).toEqual(['Main', 'Inner']);
    const layer = back.layers.find(isCompLayer)!;
    expect(layer.drawings).toEqual([]);
    expect(layer.clips[0]).toMatchObject({ comp: inner, start: 5, length: 30, mode: 'render', futureClipField: 3 });
    expect((findComp(back, inner) as Record<string, unknown>).futureCompField).toBe('x');
    expect(compLayers(back, inner)).toHaveLength(1);
  });

  it('switching comps swaps content in place and back exactly', () => {
    const { doc, inner, main } = setup();
    const layers = doc.layers, nodes = doc.nodes, settings = doc.settings, before = json(doc);
    expect(openCompIn(doc, inner)).toBe(main);
    expect(doc.openComp).toBe(inner);
    expect(doc.settings).toBe(settings);
    expect(doc.settings.frames).toBe(30);
    expect(doc.layers).not.toBe(layers);
    expect(findComp(doc, main)!.layers).toBe(layers);
    openCompIn(doc, main);
    expect(doc.layers).toBe(layers);
    expect(doc.nodes).toBe(nodes);
    expect(json(doc)).toEqual(before);
  });

  it('a comp view shows a closed comp with the shared pools', () => {
    const { doc, inner, main } = setup();
    expect(compView(doc, main)).toBe(doc);
    const v = compView(doc, inner)!;
    expect(v.looks).toBe(doc.looks);
    expect(v.layers).toBe(findComp(doc, inner)!.layers);
    expect(v.settings.frames).toBe(30);
    expect(v.settings.fps).toBe(doc.settings.fps);
    expect(doc.settings.frames).toBe(100);
    expect(rootDocument(v)).toBe(doc);
    expect(viewedCompId(v)).toBe(inner);
    // a view of the open comp from inside another view is the project's top level
    expect(compView(v, main)).toBe(doc);
    expect(compFrames(v, main)).toBe(100);
    expect(compSettings(doc, inner).width).toBe(doc.settings.width);
    expect(() => openCompIn(v, main)).toThrow();
  });

  it('ensureComps gives a header to documents without one', () => {
    const doc = createDocument();
    delete doc.comps;
    delete doc.openComp;
    delete doc.mainComp;
    const id = ensureComps(doc);
    expect(doc.comps).toEqual([{ id, name: 'Main' }]);
    expect(ensureComps(doc)).toBe(id);
  });
});

describe('comp graph', () => {
  it('finds uses, users and refuses cycles', () => {
    const { doc, store, inner, main } = setup();
    store.execute(addClip({ comp: inner, start: 0 }));
    expect(compUses(doc, main)).toEqual([inner]);
    expect(canPlaceComp(doc, inner, main)).toBe(false); // main already holds inner
    expect(canPlaceComp(doc, main, main)).toBe(false);
    const third = newComp({ name: 'Third' });
    store.execute(third);
    expect(canPlaceComp(doc, inner, third.result!.id)).toBe(true);
    // inner holds third: main -> inner -> third
    store.execute(switchComp(inner));
    store.execute(addClip({ comp: third.result!.id, start: 0 }));
    expect(() => store.execute(addClip({ comp: main, start: 0 }))).toThrow(CompOpError);
    store.execute(switchComp(main));
    expect([...compUsesDeep(doc, main)].sort()).toEqual([inner, third.result!.id].sort());
    expect(canPlaceComp(doc, third.result!.id, main)).toBe(false);
    expect(compsInDependencyOrder(doc)).toEqual([third.result!.id, inner, main]);
    expect(compUsers(doc, third.result!.id).map((u) => u.compId)).toEqual([inner]);
    expect(canDeleteComp(doc, inner).ok).toBe(false);
    expect(canDeleteComp(doc, inner, true).ok).toBe(true);
    expect(canDeleteComp(doc, main, true).ok).toBe(false); // open
  });
});

describe('comp commands', () => {
  it('new / rename / duplicate / main / delete undo cleanly', () => {
    const { doc, store, inner } = setup();
    const before = json(doc);
    store.execute(renameComp(inner, 'Walk'));
    expect(findComp(doc, inner)!.name).toBe('Walk');
    const dup = duplicateComp(inner);
    store.execute(dup);
    const copy = dup.result!;
    expect(copy.name).toBe('Walk copy');
    expect(doc.comps!.map((c) => c.id)).toEqual([doc.openComp, inner, copy.id]);
    // every id inside the copy is new, references follow
    const a = collectIds(findComp(doc, inner)), b = collectIds(copy);
    expect([...a].some((id) => b.has(id))).toBe(false);
    const cam = copy.nodes!.find((n) => n.type === 'camera')!;
    expect(copy.nodes!.some((n) => n.id === cam.id)).toBe(true);
    store.execute(setMainComp(copy.id));
    expect(doc.mainComp).toBe(copy.id);
    store.execute(deleteComp(copy.id));
    expect(doc.mainComp).toBe(doc.comps![0].id);
    for (let i = 0; i < 4; i++) store.undo();
    expect(json(doc)).toEqual(before);
    for (let i = 0; i < 4; i++) store.redo();
    expect(doc.comps!.map((c) => c.id)).toEqual([doc.openComp, inner]);
  });

  it('switchComp is an undo step that reports reset', () => {
    const { doc, store, inner, main } = setup();
    const changes: boolean[] = [];
    store.subscribe((c) => changes.push(c.reset));
    store.execute(switchComp(inner));
    expect(doc.openComp).toBe(inner);
    // an edit in the inner comp, then back to main
    const s = makeStroke(doc.nodes.find((n) => n.type === 'surface')!.id);
    store.execute(addStroke(s, doc.layers[0].id, doc.layers[0].drawings[0].id));
    store.execute(switchComp(main));
    expect(findComp(doc, inner)!.strokes).toHaveLength(1);
    store.undo(); // back into inner
    store.undo(); // the stroke goes, in the comp it was drawn in
    expect(doc.openComp).toBe(inner);
    expect(doc.strokes).toHaveLength(0);
    store.undo();
    expect(doc.openComp).toBe(main);
    expect(changes).toEqual([true, false, true, true, false, true]);
  });

  it('deleting a used comp removes its clips (and their keys) everywhere', () => {
    const { doc, store, inner } = setup();
    const add = addClip({ comp: inner, start: 0 });
    store.execute(add);
    store.execute(setKey(add.result!.clip.id, 'opacity', 0, 0.5));
    expect(() => store.execute(deleteComp(inner))).toThrow(CompOpError);
    store.execute(deleteComp(inner, { removeClips: true }));
    expect(doc.layers.find(isCompLayer)!.clips).toEqual([]);
    expect(doc.tracks).toEqual([]);
    store.undo();
    expect(doc.layers.find(isCompLayer)!.clips).toHaveLength(1);
    expect(doc.tracks).toHaveLength(1);
  });
});

describe('clip commands', () => {
  function withClip() {
    const s = setup();
    const add = addClip({ comp: s.inner, start: 10 });
    s.store.execute(add);
    return { ...s, layer: s.doc.layers.find(isCompLayer)!, id: add.result!.clip.id };
  }
  const get = (doc: PDDocument, id: string) => findClip(doc, id)!.clip;
  const innerTimes = (c: Clip, from: number, to: number) => {
    const out: number[] = [];
    for (let t = from; t < to; t++) out.push(clipActiveAt(c, t) ? clipInnerTime(c, t, 1000) : NaN);
    return out;
  };

  it('adds on a new comp layer named after the comp, at the top', () => {
    const { doc, layer, id } = withClip();
    expect(doc.layers.at(-1)).toBe(layer);
    expect(layer.name).toBe('Inner');
    expect(get(doc, id)).toMatchObject({ start: 10, length: 30, speed: 1, mode: 'scene' });
    expect(findById(doc, id)).toBe(get(doc, id));
    expect(resolveProperty(doc, id, 'opacity')?.owner).toBe('clip');
  });

  it('a second clip in a taken range goes on a new layer above; free ranges share the layer', () => {
    const { doc, store, inner, layer } = withClip();
    store.execute(addClip({ comp: inner, start: 20, layerId: layer.id }));
    expect(doc.layers.filter(isCompLayer)).toHaveLength(2);
    store.execute(addClip({ comp: inner, start: 40, layerId: layer.id }));
    expect(layer.clips.map((c) => c.start)).toEqual([10, 40]);
    expect(nearestFreeStart(layer, 72, 10)).toBe(72);
    expect(nearestFreeStart(layer, 62, 10)).toBe(70);
    expect(nearestFreeStart(layer, 12, 5)).toBe(5);
  });

  it('moves with its keys, refuses overlaps, one undo step per drag', () => {
    const { doc, store, inner, layer, id } = withClip();
    store.execute(setKey(id, 'opacity', 12, 0.25));
    store.execute(addClip({ comp: inner, start: 50, layerId: layer.id }));
    store.beginGesture('drag');
    store.execute(moveClip(id, 12));
    store.execute(moveClip(id, 15));
    store.endGesture();
    expect(get(doc, id).start).toBe(15);
    expect(doc.tracks[0].keys[0].t).toBe(17);
    expect(() => store.execute(moveClip(id, 30))).toThrow(CompOpError);
    store.undo();
    expect(get(doc, id).start).toBe(10);
    expect(doc.tracks[0].keys[0].t).toBe(12);
  });

  it('trims without moving the content (forward and reversed)', () => {
    for (const reverse of [false, true]) {
      const { doc, store, id } = withClip();
      store.execute(setProperty(id, 'reverse', reverse));
      const ref = innerTimes(get(doc, id), 0, 60);
      store.execute(trimClip(id, 'start', 14));
      store.execute(trimClip(id, 'end', 33));
      const c = get(doc, id);
      expect([c.start, c.length]).toEqual([14, 19]);
      innerTimes(c, 0, 60).forEach((x, t) => {
        if (!Number.isNaN(x)) expect(x).toBe(ref[t]);
      });
      store.execute(trimClip(id, 'end', 5)); // clamped to length 1
      expect(get(doc, id).length).toBe(1);
    }
  });

  it('split keeps the picture and copies the keys', () => {
    for (const reverse of [false, true]) {
      const { doc, store, id } = withClip();
      store.execute(setProperty(id, 'speed', reverse ? -1.5 : 1.5));
      store.execute(setKey(id, 'opacity', 20, 0.5));
      const ref = innerTimes(get(doc, id), 0, 60);
      const cmd = splitClip(id, 22);
      store.execute(cmd);
      const a = get(doc, id), b = cmd.result!;
      expect([a.start, a.length, b.start, b.length]).toEqual([10, 12, 22, 18]);
      for (let t = 0; t < 60; t++) {
        const c = clipActiveAt(a, t) ? a : clipActiveAt(b, t) ? b : undefined;
        if (c) expect(clipInnerTime(c, t, 1000)).toBeCloseTo(ref[t]);
        else expect(ref[t]).toBeNaN();
      }
      expect(doc.tracks.filter((tr) => tr.target === b.id)).toHaveLength(1);
      expect(() => store.execute(splitClip(id, 10))).toThrow(CompOpError);
    }
  });

  it('speed keeps the source span; stretch keeps it too', () => {
    const { doc, store, id } = withClip();
    store.execute(setClipSpeed(id, 2));
    expect(get(doc, id)).toMatchObject({ speed: 2, length: 15 });
    store.execute(stretchClip(id, 60));
    expect(get(doc, id).length).toBe(60);
    expect(get(doc, id).speed).toBeCloseTo(0.5);
    store.execute(setClipSpeed(id, -1));
    expect(get(doc, id)).toMatchObject({ speed: -1, length: 30 });
    expect(() => store.execute(setClipSpeed(id, 0))).toThrow(CompOpError);
  });

  it('duplicate, delete, time remap', () => {
    const { doc, store, layer, id } = withClip();
    store.execute(setKey(id, 'opacity', 10, 1));
    const dup = duplicateClip(id);
    store.execute(dup);
    expect(dup.result!.clip.start).toBe(40);
    expect(dup.result!.layerId).toBe(layer.id);
    expect(doc.tracks.find((t) => t.target === dup.result!.clip.id)!.keys[0].t).toBe(40);
    store.execute(setClipRemap(id, true));
    const tr = doc.tracks.find((t) => t.target === id && t.path === 'remapTime')!;
    expect(tr.keys.map((k) => [k.t, k.v])).toEqual([[10, 0], [39, 29]]);
    expect(readProperty(doc, id, 'remap')).toBe(true);
    store.execute(deleteClips([id, dup.result!.clip.id]));
    expect(layer.clips).toEqual([]);
    expect(doc.tracks).toEqual([]);
    store.undo();
    expect(layer.clips).toHaveLength(2);
  });
});

describe('precompose', () => {
  it('moves the layers and what only they use; copies shared nodes and cameras; undo restores', () => {
    const doc = createDocument({ frames: 48 });
    const store = new DocStore(doc);
    const home = doc.nodes.find((n) => n.type === 'surface')!;
    const group = { id: newId('n'), type: 'group', name: 'G', parent: null, transform: { t: [5, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' } } as PDDocument['nodes'][number];
    doc.nodes.push(group);
    const keep = doc.layers[0];
    const moved = { id: newId('L'), name: 'Fx', visible: true, opacity: 1, drawings: [{ id: newId('d'), start: 0, length: 48, strokes: [] as string[] }] };
    doc.layers.push(moved);
    const a = makeStroke(home.id, { group: group.id });
    const b = makeStroke(home.id);
    doc.strokes.push(a, b);
    moved.drawings[0].strokes.push(a.id);
    keep.drawings[0].strokes.push(b.id);
    doc.tracks.push({ id: newId('tr'), target: a.id, path: 'reveal.head', keys: [{ t: 0, v: 0 }] });
    doc.tracks.push({ id: newId('tr'), target: home.id, path: 'transform.t.0', keys: [{ t: 0, v: 1 }] });
    const before = json(doc);

    const cmd = precompose([moved.id]);
    store.execute(cmd);
    const { comp, layerId, clip } = cmd.result!;
    // parent: the kept layer, then the comp layer in the moved layer's place
    expect(doc.layers.map((l) => l.id)).toEqual([keep.id, layerId]);
    expect((doc.layers[1] as CompLayer).clips[0]).toMatchObject({ comp: comp.id, start: 0, length: 48, srcIn: 0, speed: 1, mode: 'scene' });
    expect(clip.transform).toEqual({ t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' });
    expect(doc.strokes.map((s) => s.id)).toEqual([b.id]);
    // the group moved (only the moved stroke used it); the Home Plane and camera were copied
    expect(doc.nodes.some((n) => n.id === group.id)).toBe(false);
    expect(comp.nodes!.some((n) => n.id === group.id)).toBe(true);
    const homeCopy = comp.nodes!.find((n) => n.type === 'surface')!;
    expect(homeCopy.id).not.toBe(home.id);
    expect(comp.nodes!.filter((n) => n.type === 'camera')).toHaveLength(1);
    expect(comp.strokes![0]).toMatchObject({ id: a.id, surface: homeCopy.id, group: group.id });
    // keys: the stroke's moved, the shared node's copied (and kept in the parent)
    expect(comp.tracks!.map((t) => t.target).sort()).toEqual([a.id, homeCopy.id].sort());
    expect(doc.tracks.map((t) => t.target)).toEqual([home.id]);
    expect(comp.settings).toMatchObject({ frames: 48, width: doc.settings.width, height: doc.settings.height });
    expect(compUses(doc, doc.openComp!)).toEqual([comp.id]);
    // the original objects were not touched (copy-on-write)
    expect(a.surface).toBe(home.id);

    store.undo();
    expect(json(doc)).toEqual(before);
    store.redo();
    expect(doc.layers.map((l) => l.id)).toEqual([keep.id, layerId]);
  });

  it('a stroke listed by a staying layer too is copied', () => {
    const doc = createDocument();
    const store = new DocStore(doc);
    const home = doc.nodes.find((n) => n.type === 'surface')!;
    const s = makeStroke(home.id);
    doc.strokes.push(s);
    doc.layers[0].drawings[0].strokes.push(s.id);
    const other = { id: newId('L'), name: 'B', visible: true, drawings: [{ id: newId('d'), start: 0, length: 10, strokes: [s.id] }] };
    doc.layers.push(other);
    const cmd = precompose([other.id]);
    store.execute(cmd);
    const comp = cmd.result!.comp;
    expect(doc.strokes.map((x) => x.id)).toEqual([s.id]);
    expect(comp.strokes![0].id).not.toBe(s.id);
    expect(comp.layers![0].drawings[0].strokes).toEqual([comp.strokes![0].id]);
  });
});

describe('refs', () => {
  it('remaps every reference, numeric arrays copied', () => {
    const data = { id: 'a', list: ['a', 'b'], nested: { ref: 'a', nums: [1, 2] } };
    const out = remapIds(data, new Map([['a', 'z']]));
    expect(out).toEqual({ id: 'z', list: ['z', 'b'], nested: { ref: 'z', nums: [1, 2] } });
    expect(out.nested.nums).not.toBe(data.nested.nums);
  });
});

describe('clips as targets elsewhere', () => {
  it('exposed overrides copy the comp layer and leave the document alone', async () => {
    const { withExposedOverrides } = await import('../exposed');
    const { doc, store, inner } = setup();
    const add = addClip({ comp: inner, start: 0 });
    store.execute(add);
    const id = add.result!.clip.id;
    doc.exposed = [{ name: 'fade', target: id, path: 'opacity', min: 0, max: 1 }];
    const out = withExposedOverrides(doc, { fade: 0.25 });
    const layer = out.layers.find(isCompLayer)!;
    expect(layer.clips[0].opacity).toBe(0.25);
    expect(findClip(doc, id)!.clip.opacity).toBe(1);
    expect(out.layers).not.toBe(doc.layers);
  });
});
