import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { createDocument, createNode, newId, type PDDocument, type Stroke } from '../../core';
import { pathFromPolyline } from '../../curves/bezier';
import { evaluateScene } from '../evaluate';
import {
  combFromPolylines, createVectorField, decodeFieldImage, decodeFloats, decodePixel, encodeFieldImage, encodeFloats, fieldGrid,
  fieldGridAt, makeFieldSampler, paintField, registerFieldProvider, sampleGrid, DEFAULT_IMPORT,
} from './field';
import { followPlacement, setLiveBrush } from './follow';
import { forcesForStroke, prepareForces } from './prepare';
import '../modifiers';
import { strokeForceInfo } from '../modifiers/force.mod';
import { P_EXT_FORCES, STROKE_PARAM_FLOATS } from '../reveal/params';
import { StrokeParamTable } from '../reveal/table';
import { dotGrid, fieldBlockPoint, FIELD_DOT_RES } from './fieldGpu';
import { FORCE_FLOATS, R_FIELD } from './record';

describe('vector field assets', () => {
  it('decodes image pixels: 0.5 = zero, range, flips, unsigned, alpha strength', () => {
    expect(decodePixel(255, 0, 128, 255, DEFAULT_IMPORT)[0]).toBeCloseTo(1);
    expect(decodePixel(255, 0, 128, 255, DEFAULT_IMPORT)[1]).toBeCloseTo(-1);
    expect(Math.abs(decodePixel(255, 0, 127.5, 255, DEFAULT_IMPORT)[2])).toBeLessThan(1e-9);
    expect(decodePixel(255, 0, 0, 255, { ...DEFAULT_IMPORT, range: 3 })[0]).toBeCloseTo(3);
    expect(decodePixel(255, 0, 0, 255, { ...DEFAULT_IMPORT, flip: [true, false, false] })[0]).toBeCloseTo(-1);
    expect(decodePixel(255, 0, 0, 255, { ...DEFAULT_IMPORT, unsigned: true })[1]).toBe(0);
    expect(decodePixel(255, 128, 128, 51, { ...DEFAULT_IMPORT, alphaStrength: true })[0]).toBeCloseTo(0.2);
  });

  it('image rows are flipped (row 0 = top) and encode/decode round-trips', () => {
    // 1x2 image: top pixel points +X, bottom -X
    const img = [255, 128, 128, 255, 0, 128, 128, 255];
    const g = decodeFieldImage(img, 1, 2, 1, 2);
    expect(g[0]).toBeCloseTo(-1); // field row 0 = bottom
    expect(g[3]).toBeCloseTo(1);
    const enc = encodeFieldImage({ w: 1, h: 2, data: g });
    expect(enc[0]).toBe(255);
    const f = new Float32Array([1.5, -2, 0.25]);
    expect(Array.from(decodeFloats(encodeFloats(f)))).toEqual([1.5, -2, 0.25]);
  });

  it('paint brushes and comb from strokes', () => {
    const f = createVectorField('f', 'F', 's', [100, 100], 16, 16);
    const g = fieldGrid(f);
    paintField(g, { type: 'comb', cx: 8, cy: 8, radius: 4, strength: 1, dir: [1, 0] });
    expect(sampleGrid(g, 8, 8)[0]).toBeCloseTo(1);
    paintField(g, { type: 'swirl', cx: 8, cy: 8, radius: 6, strength: 1 });
    const v = sampleGrid(g, 11, 8);
    expect(v[1]).toBeGreaterThan(0.5); // counter-clockwise around the centre
    paintField(g, { type: 'erase', cx: 8, cy: 8, radius: 20, strength: 1 });
    expect(sampleGrid(g, 8, 8)[0]).toBeCloseTo(0);
    paintField(g, { type: 'set', cx: 8, cy: 8, radius: 3, strength: 1, value: [0, 0, 1] });
    expect(sampleGrid(g, 8, 8)[2]).toBeCloseTo(1);
    const g2 = fieldGrid(createVectorField('f2', 'F', 's', [100, 100], 16, 16));
    combFromPolylines(g2, [[2, 2, 14, 2]], 2);
    expect(sampleGrid(g2, 8, 2)[0]).toBeGreaterThan(0.9);
  });

  it('sampler: blend, scroll over time; per-frame providers', () => {
    const doc = createDocument();
    const a = createVectorField('a', 'A', 's', [100, 100], 8, 8);
    const b = createVectorField('b', 'B', 's', [100, 100], 8, 8);
    fieldGrid(a).data.fill(0).forEach((_, i, arr) => { if (i % 3 === 0) arr[i] = 1; });
    fieldGrid(b).data.forEach((_, i, arr) => { if (i % 3 === 1) arr[i] = 1; });
    const s = makeFieldSampler(doc, a, b, mat4.create(), { blend: 0.5, scroll: [0, 0], rotate: 0 }, 24);
    const v = s([0, 0, 0], 0);
    expect(v[0]).toBeCloseTo(0.5);
    expect(v[1]).toBeCloseTo(0.5);
    const scroll = makeFieldSampler(doc, a, undefined, mat4.create(), { blend: 0, scroll: [1000, 0], rotate: 0 }, 24);
    expect(scroll([0, 0, 0], 24)[0]).toBe(0); // scrolled off the grid
    registerFieldProvider({ id: 'test', frame: (_f, t) => ({ w: 2, h: 2, data: new Float32Array(12).fill(t) }) });
    const p = { ...createVectorField('p', 'P', 's', [10, 10], 2, 2), provider: 'test' };
    expect(fieldGridAt(doc, p, 7).data[0]).toBe(7);
  });
});

function makeDoc(): { doc: PDDocument; carrier: Stroke; other: Stroke } {
  const doc = createDocument({ frames: 100 });
  const surface = doc.nodes.find((n) => n.type === 'surface')!;
  const mk = (pts: [number, number, number][]): Stroke => {
    const path = pathFromPolyline(pts);
    const s: Stroke = {
      id: newId('k'), kind: 'ink', surface: surface.id, look: doc.settings.defaultLook, color: [0, 0, 0, 1], seed: 1,
      curve: { type: 'bezier', closed: false, count: pts.length, points: path.points }, channels: { width: { keys: [[0, 4], [1, 4]] } },
    };
    doc.strokes.push(s);
    doc.layers[0].drawings[0].strokes.push(s.id);
    return s;
  };
  const carrier = mk([[0, 0, 0], [100, 0, 0]]);
  const other = mk([[0, 50, 0], [100, 50, 0]]);
  return { doc, carrier, other };
}

describe('vector fields at the particle stage', () => {
  it('a field force with target particles reaches the dots, and its packed block matches the CPU sampler', () => {
    const { doc, carrier } = makeDoc();
    const surface = doc.nodes.find((n) => n.type === 'surface')!;
    surface.transform.t = [20, -10, 0];
    const a = createVectorField('fa', 'A', surface.id, [200, 200], 16, 16);
    const b = createVectorField('fb', 'B', surface.id, [300, 150], 8, 8);
    paintField(fieldGrid(a), { type: 'swirl', cx: 8, cy: 8, radius: 9, strength: 1 });
    paintField(fieldGrid(b), { type: 'set', cx: 4, cy: 4, radius: 9, strength: 1, value: [0.2, -0.4, 0.7] });
    doc.fields = [a, b];
    const force = createNode('force', {
      kind: 'field', field: a.id, fieldB: b.id, fieldBlend: 0.3, scrollX: 5, scrollY: -3, fieldRotate: 20, shape: 'infinite', target: 'particles',
    });
    doc.nodes.push(force);
    const t = 12;
    const scene = evaluateScene(doc, t);
    const es = scene.strokes.find((x) => x.stroke.id === carrier.id)!;
    const info = strokeForceInfo(es.stroke, { doc, scene, time: t, frame: scene.frame } as never)!;
    expect(info.sf.strokes.length).toBe(0);
    expect(info.sf.particles.map((f) => f.id)).toEqual([force.id]);

    const table = new StrokeParamTable();
    table.begin();
    const slot = table.add(es.stroke, 100, t / 24);
    expect(slot).toBeGreaterThan(0);
    const base = table.data[slot * STROKE_PARAM_FLOATS + P_EXT_FORCES + 2];
    const pf = info.sf.particles[0];
    const block = table.data[base * STROKE_PARAM_FLOATS + pf.index * FORCE_FLOATS + R_FIELD];
    expect(block).toBeGreaterThan(0);
    let moved = 0;
    for (const p of [[0, 0, 0], [35, -20, 0], [-60, 42, 3], [90, 80, 0], [500, 0, 0]] as [number, number, number][]) {
      const cpu = pf.extra.field!(p, t);
      const gpu = fieldBlockPoint(table.data, block, p, t / 24, 0.3, [5, -3], 20);
      for (let c = 0; c < 3; c++) expect(gpu[c]).toBeCloseTo(cpu[c], 4);
      moved += Math.hypot(...cpu);
    }
    expect(moved).toBeGreaterThan(1);
    // a second stroke under the same force reuses the packed grids
    const used = table.byteLength;
    table.add({ ...es.stroke }, 100, t / 24, es.stroke);
    expect(table.byteLength).toBe(used + STROKE_PARAM_FLOATS * 4);
  });

  it('a force with no field picked does nothing to dots (no block)', () => {
    const { doc, carrier } = makeDoc();
    doc.nodes.push(createNode('force', { kind: 'field', shape: 'infinite', target: 'particles' }));
    const scene = evaluateScene(doc, 0);
    const es = scene.strokes.find((x) => x.stroke.id === carrier.id)!;
    const info = strokeForceInfo(es.stroke, { doc, scene, time: 0, frame: scene.frame } as never)!;
    const table = new StrokeParamTable();
    table.begin();
    const slot = table.add(es.stroke, 100, 0);
    const base = table.data[slot * STROKE_PARAM_FLOATS + P_EXT_FORCES + 2];
    expect(table.data[base * STROKE_PARAM_FLOATS + info.sf.particles[0].index * FORCE_FLOATS + R_FIELD]).toBe(0);
  });

  it('large grids are resampled for the dots and stay close to the full grid', () => {
    const f = createVectorField('big', 'Big', 's', [100, 100], 256, 256);
    const g = fieldGrid(f);
    paintField(g, { type: 'swirl', cx: 128, cy: 128, radius: 120, strength: 1 });
    const d = dotGrid(g);
    expect([d.w, d.h]).toEqual([FIELD_DOT_RES, FIELD_DOT_RES]);
    for (const [x, y] of [[0.3, 0.4], [0.7, 0.55], [0.5, 0.9]]) {
      const full = sampleGrid(g, x * (g.w - 1), y * (g.h - 1));
      const low = sampleGrid(d, x * (d.w - 1), y * (d.h - 1));
      for (let c = 0; c < 3; c++) expect(low[c]).toBeCloseTo(full[c], 1);
    }
    const small = fieldGrid(createVectorField('s', 'S', 's', [100, 100], 16, 16));
    expect(dotGrid(small)).toBe(small);
  });
});

describe('forces that ride a line', () => {
  it('position follows the keyed draw-on head over time', () => {
    const { doc, carrier } = makeDoc();
    carrier.reveal = { mode: 'whole', head: 0 };
    doc.tracks.push({ id: newId('t'), target: carrier.id, path: 'reveal.head', keys: [{ t: 0, v: 0, in: 'linear', out: 'linear' }, { t: 10, v: 1, in: 'linear', out: 'linear' }] } as never);
    const force = createNode('force', { kind: 'gravity', follow: { stroke: carrier.id, linger: 0.5 } });
    doc.nodes.push(force);
    const at = (t: number) => {
      const scene = evaluateScene(doc, t);
      return followPlacement(doc, scene, force, mat4.create(), t, 24)!;
    };
    expect(at(5).world[12]).toBeCloseTo(50, 0);
    expect(at(2.5).world[12]).toBeCloseTo(25, 0);
    expect(at(5).strength).toBe(1);
    // before the line starts drawing: off (whenHidden off)
    expect(at(0).strength).toBe(0);
    // linger: fades out over 0.5 s (12 frames) after the head finished at frame 10
    expect(at(16).strength).toBeCloseTo(0.5, 1);
    expect(at(30).strength).toBe(0);
    // the same frame evaluated directly gives the same place (pure function of time)
    expect(at(7).world[12]).toBeCloseTo(at(7).world[12]);
    // orient: X axis along the line, offset in (tangent, side, normal)
    force.follow = { stroke: carrier.id, offset: [0, 0, 10] };
    expect(at(5).world[14]).toBeCloseTo(10);
    expect(at(5).world[0]).toBeCloseTo(1);
  });

  it('brush-bound forces follow the live pen and are off otherwise', () => {
    const { doc } = makeDoc();
    const force = createNode('force', { kind: 'gravity', follow: { stroke: 'brush', strengthLink: 'pressure' } });
    const scene = evaluateScene(doc, 0);
    expect(followPlacement(doc, scene, force, mat4.create(), 0, 24)!.strength).toBe(0);
    setLiveBrush({ pos: [5, 6, 0], tangent: [1, 0, 0], normal: [0, 0, 1], pressure: 0.4 });
    const r = followPlacement(doc, scene, force, mat4.create(), 0, 24)!;
    expect(r.world[12]).toBe(5);
    expect(r.strength).toBeCloseTo(0.4);
    setLiveBrush(null);
  });

  it('the carrier is excluded from its own force unless included', () => {
    const { doc, carrier, other } = makeDoc();
    const force = createNode('force', { kind: 'gravity', shape: 'infinite', target: 'strokes', follow: { stroke: carrier.id } });
    doc.nodes.push(force);
    const scene = evaluateScene(doc, 5);
    const frame = prepareForces(doc, scene);
    const nodes = (id: string) => scene.nodes.get(id);
    const es = (s: Stroke) => scene.strokes.find((x) => x.stroke.id === s.id)!;
    expect(forcesForStroke(frame, es(carrier), nodes).strokes.length).toBe(0);
    expect(forcesForStroke(frame, es(other), nodes).strokes.length).toBe(1);
  });
});

describe('global or local reach', () => {
  it('scene root = global; group, surface, layer and stroke attachments limit reach; effectsOff and target override', () => {
    const { doc, carrier, other } = makeDoc();
    const group = createNode('group', { name: 'G' });
    doc.nodes.push(group);
    other.group = group.id;
    const f = (fields: Record<string, unknown>) => {
      const n = createNode('force', { kind: 'wind', shape: 'infinite', target: 'both', ...fields });
      doc.nodes.push(n);
      return n;
    };
    const global = f({});
    const inGroup = f({ parent: group.id });
    const onStroke = f({ attach: { stroke: carrier.id } });
    const onLayer = f({ attach: { layer: doc.layers[0].id } });
    const listed = f({ affects: { mode: 'exclude', ids: [carrier.id] } });
    const scene = evaluateScene(doc, 0);
    const frame = prepareForces(doc, scene);
    const nodes = (id: string) => scene.nodes.get(id);
    const ids = (s: Stroke) => forcesForStroke(frame, scene.strokes.find((x) => x.stroke.id === s.id)!, nodes).strokes.map((x) => x.id).sort();
    expect(ids(carrier)).toEqual([global.id, onStroke.id, onLayer.id].sort());
    expect(ids(other)).toEqual([global.id, inGroup.id, onLayer.id, listed.id].sort());
    other.effectsOff = [global.id];
    group.effectsOff = [onLayer.id];
    const scene2 = evaluateScene(doc, 0);
    const ids2 = forcesForStroke(prepareForces(doc, scene2), scene2.strokes.find((x) => x.stroke.id === other.id)!, (id) => scene2.nodes.get(id)).strokes.map((x) => x.id).sort();
    expect(ids2).toEqual([inGroup.id, listed.id].sort());
    carrier.forceTarget = 'particles';
    const scene3 = evaluateScene(doc, 0);
    const sf = forcesForStroke(prepareForces(doc, scene3), scene3.strokes.find((x) => x.stroke.id === carrier.id)!, (id) => scene3.nodes.get(id));
    expect(sf.strokes.length).toBe(0);
    expect(sf.particles.length).toBe(3);
  });

  it('a local force moves with its group', () => {
    const { doc, other } = makeDoc();
    const group = createNode('group', { name: 'G' });
    group.transform.t = [1000, 0, 0];
    doc.nodes.push(group);
    other.group = group.id;
    const n = createNode('force', { kind: 'gravity', parent: group.id });
    doc.nodes.push(n);
    const scene = evaluateScene(doc, 0);
    expect(prepareForces(doc, scene).forces[0].world[12]).toBe(1000);
  });
});
