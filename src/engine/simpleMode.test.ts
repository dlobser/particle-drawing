/**
 * Simple mode (core/simpleMode.ts): with `settings.simpleMode` on, evaluation and the bake stage skip
 * every dynamic feature; switching it off restores the same pictures. The document is never changed.
 */
import { describe, expect, it } from 'vitest';
import { createDocument, createNode, newId, setProperty, SETTINGS_ID, type PDDocument, type Stroke } from '../core';
import { createDriver } from '../core/drivers';
import { serializeDocument, parseDocument } from '../core/serialize';
import { isSimpleMode, shownInMode } from '../core/simpleMode';
import { DocStore } from '../core/store';
import { pathFromPolyline } from '../curves/bezier';
import { BakeCache } from './bake/cache';
import { S_POS } from './bake/layout';
import { evaluateScene } from './evaluate';
import { activeModifiers, modifiers } from './modifiers';
import { StrokeParamTable } from './reveal/table';
import { strokeTimeDependence } from './tilecache/timeDependence';
import { lookIsTimeVarying } from './bakeimage/records';
import { defaultRenderSettings, fileRenderOptions, renderSummary } from '../io/render/settings';

function setup(x0 = 0, extra: Partial<Stroke> = {}): { doc: PDDocument; stroke: Stroke } {
  const doc = createDocument({ frames: 100 });
  const surface = doc.nodes.find((n) => n.type === 'surface')!;
  const path = pathFromPolyline([[x0, 0, 0], [x0 + 100, 0, 0]]);
  const stroke: Stroke = {
    id: newId('k'), kind: 'ink', surface: surface.id, look: doc.settings.defaultLook, color: [0, 0, 0, 1], seed: 3,
    curve: { type: 'bezier', closed: false, count: 2, points: path.points }, channels: { width: { keys: [[0, 8], [1, 8]] } },
    ...extra,
  };
  doc.strokes.push(stroke);
  doc.layers[0].drawings[0].strokes.push(stroke.id);
  return { doc, stroke };
}
const simple = (doc: PDDocument, on: boolean) => {
  doc.settings.simpleMode = on;
};
const addWind = (doc: PDDocument) =>
  doc.nodes.push(createNode('force', { kind: 'wind', strength: 10, gust: 0, timing: 'origin', shape: 'infinite', falloff: 'none', target: 'strokes' }));

describe('simple mode: evaluation', () => {
  it('the setting is off by default and read from the settings', () => {
    const { doc } = setup();
    expect(isSimpleMode(doc.settings)).toBe(false);
    expect(evaluateScene(doc, 0).simple).toBe(false);
    simple(doc, true);
    expect(evaluateScene(doc, 0).simple).toBe(true);
  });

  it('forces: displaced when off, untouched when on, restored when off again (same bake cache)', () => {
    const { doc, stroke } = setup();
    addWind(doc);
    const cache = new BakeCache();
    const x = (t: number) => {
      const scene = evaluateScene(doc, t);
      const es = scene.strokes.find((s) => s.stroke.id === stroke.id)!;
      return cache.get(es, { doc, scene, time: t, frame: t }).baked.data[S_POS];
    };
    expect(x(12)).toBeCloseTo(10);
    simple(doc, true);
    expect(x(12)).toBeCloseTo(0);
    expect(x(13)).toBeCloseTo(0);
    simple(doc, false);
    expect(x(12)).toBeCloseTo(10);
    expect(stroke.curve.points[0]).toBe(0); // the document is never changed
  });

  it('echo: copies when off, only the stroke when on', () => {
    const { doc, stroke } = setup(0, { echo: { count: 4, timeOffset: 0, forceSteps: 0 } });
    expect(evaluateScene(doc, 5).strokes.length).toBe(5);
    simple(doc, true);
    const on = evaluateScene(doc, 5).strokes;
    expect(on.map((s) => s.stroke.id)).toEqual([stroke.id]);
    simple(doc, false);
    expect(evaluateScene(doc, 5).strokes.length).toBe(5);
  });

  it('drivers: driven values when off, the keyed / stored value when on; static multipliers stay', () => {
    const { doc, stroke } = setup();
    doc.drivers = [{ id: 'e1', target: stroke.id, path: 'channelMul.width', stack: [createDriver('expression', { expr: 'frame / 12' })] }];
    const width = () => evaluateScene(doc, 6).strokes[0].stroke.channels.width.keys[0][1];
    expect(width()).toBeCloseTo(4);
    simple(doc, true);
    expect(width()).toBeCloseTo(8);
    stroke.channelMul = { width: 0.5 }; // a plain (keyable) multiplier is not a driver: kept
    expect(width()).toBeCloseTo(4);
  });

  it('tween: in-betweens when off; the held key drawing when on', () => {
    const doc = createDocument({ frames: 100 });
    const surface = doc.nodes.find((n) => n.type === 'surface')!;
    const mk = (x: number): Stroke => ({
      id: newId('k'), kind: 'ink', surface: surface.id, look: doc.settings.defaultLook, color: [0, 0, 0, 1], seed: 1,
      curve: { type: 'bezier', closed: false, count: 2, points: pathFromPolyline([[x, 0, 0], [x + 50, 0, 0]]).points }, channels: {},
    });
    const a = mk(0), b = mk(100);
    doc.strokes.push(a, b);
    doc.layers[0].drawings = [{ id: 'd0', start: 0, length: 12, strokes: [a.id] }, { id: 'd1', start: 12, length: 12, strokes: [b.id] }];
    doc.layers[0].tween = { enabled: true };
    expect(evaluateScene(doc, 6).strokes.map((s) => s.stroke.id)).toEqual([`${a.id}~tw`]);
    simple(doc, true);
    expect(evaluateScene(doc, 6).strokes.map((s) => s.stroke.id)).toEqual([a.id]);
    expect(evaluateScene(doc, 13).strokes.map((s) => s.stroke.id)).toEqual([b.id]);
  });

  it('draw-on: the line is fully drawn (no reveal) when on, group reveal ignored; the document keeps it', () => {
    const { doc, stroke } = setup(0, { reveal: { mode: 'whole', head: 0.3 } });
    const group = createNode('group', { name: 'G', reveal: { head: 0 } });
    doc.nodes.push(group);
    stroke.group = group.id;
    const ev = () => evaluateScene(doc, 0).strokes[0].stroke;
    expect((ev().reveal as { head: number }).head).toBeCloseTo(0);
    simple(doc, true);
    expect(ev().reveal).toBeUndefined();
    expect(ev().id).toBe(stroke.id);
    expect((stroke.reveal as { head: number }).head).toBe(0.3);
    // a reveal-only parameter block is not needed any more
    const t = new StrokeParamTable();
    t.isSimple = () => true;
    t.begin();
    expect(t.add(ev(), 100, 0)).toBe(0);
  });

  it('keyed transforms keep animating', () => {
    const { doc, stroke } = setup();
    stroke.transform = { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' };
    doc.tracks.push({ id: newId('t'), target: stroke.id, path: 'transform.t.0', keys: [{ t: 0, v: 0 }, { t: 10, v: 50 }] } as never);
    simple(doc, true);
    const tx = (t: number) => (evaluateScene(doc, t).strokes[0].model as Float32Array)[12];
    expect(tx(0)).toBeCloseTo(0);
    expect(tx(10)).toBeCloseTo(50);
  });

  it('accumulation, motion blur, progressive viewport and depth effects off in the evaluated settings', () => {
    const { doc } = setup();
    doc.settings.accumulation = { passes: 16, viewport: true, spreadShutter: true, shutter: 0.5 };
    doc.settings.depth = { enabled: true };
    simple(doc, true);
    const s = evaluateScene(doc, 0).settings as Record<string, Record<string, unknown>>;
    expect(s.accumulation.passes).toBe(1);
    expect(s.accumulation.viewport).toBe(false);
    expect(s.accumulation.spreadShutter).toBe(false);
    expect(s.depth.enabled).toBe(false);
    expect((doc.settings.accumulation as { passes: number }).passes).toBe(16);
  });

  it('moving grain is held, so a static stroke is not frame-dependent (the image cache caches it)', () => {
    const { doc, stroke } = setup();
    const look = doc.looks.find((l) => l.id === doc.settings.defaultLook)!;
    const st = look.styles.find((x) => x.type === 'particles');
    expect(st).toBeTruthy();
    if (!st) return;
    st.grain = { ...(st.grain as object), mode: 'boil' };
    expect(lookIsTimeVarying(evaluateScene(doc, 0).looks.get(look.id))).toBe(true);
    simple(doc, true);
    const held = evaluateScene(doc, 0).looks.get(look.id);
    expect(lookIsTimeVarying(held)).toBe(false);
    expect(strokeTimeDependence({ look: held, stroke, extensions: [] }).frameDependent).toBe(false);
    expect((st.grain as { mode: string }).mode).toBe('boil');
  });

  it('dynamic modifiers are flagged and filtered', () => {
    const ids = (on: boolean) => activeModifiers(on).map((m) => m.id);
    for (const id of ['forces', 'fluid', 'smear', 'depthfx', 'echo', 'bleed']) {
      expect(modifiers.get(id)?.dynamic, id).toBeTruthy();
      expect(ids(true)).not.toContain(id);
      expect(ids(false)).toContain(id);
    }
    for (const id of ['symmetry', 'surfaceNormal', 'meshBind']) expect(ids(true)).toContain(id);
  });
});

describe('simple mode: document', () => {
  it('toggling is one undo step and round-trips through the file format', () => {
    const { doc } = setup();
    const store = new DocStore(doc);
    store.execute(setProperty(SETTINGS_ID, 'simpleMode', true));
    expect(isSimpleMode(store.doc.settings)).toBe(true);
    const back = parseDocument(serializeDocument(store.doc));
    expect(isSimpleMode(back.settings)).toBe(true);
    store.undo();
    expect(isSimpleMode(store.doc.settings)).toBe(false);
    expect(isSimpleMode(parseDocument(serializeDocument(store.doc)).settings)).toBe(false);
  });

  it('file renders follow it: one pass, no motion blur, at the frame time, no depth effects', () => {
    const { doc } = setup();
    doc.settings.accumulation = { passes: 16 };
    doc.settings.depth = { enabled: true };
    const s = { ...defaultRenderSettings(doc), motionBlur: true, subframes: 4, shutterAngle: 180 };
    expect(fileRenderOptions(5, s, doc).options.accumulation?.passes).toBe(64);
    simple(doc, true);
    const { time, options } = fileRenderOptions(5, s, doc);
    expect(time).toBe(5);
    expect(options.accumulation).toEqual({ passes: 1 });
    const sum = renderSummary(s, doc);
    expect([sum.passes, sum.enginePasses, sum.depth]).toEqual([1, 1, false]);
  });

  it('registrations default to shown; flagged ones hide only in simple mode', () => {
    expect(shownInMode({}, true)).toBe(true);
    expect(shownInMode({ dynamic: 'forces' }, false)).toBe(true);
    expect(shownInMode({ dynamic: 'forces' }, true)).toBe(false);
  });
});
