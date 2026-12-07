import { describe, expect, it } from 'vitest';
import { createDocument, type PDDocument, type Stroke, type Track } from '../../core';
import { createFillStroke, orderFills, remapFillBoundaries } from '../../core/fill';
import { BakeCache } from '../bake/cache';
import { SAMPLE_FLOATS, S_POS } from '../bake/layout';
import { evaluateScene } from '../evaluate';
import './order';
import '../tween/expand';
import { scatterFill } from './scatter';
import { fillTriangleSamples } from './bakeFill';

/** A closed Bezier polygon (straight segments) through the points. */
function poly(pts: [number, number][]) {
  const points: number[] = [];
  for (const [x, y] of pts) points.push(x, y, 0, x, y, 0, x, y, 0);
  return { type: 'bezier' as const, closed: true, count: pts.length, points };
}
const rect = (x: number, y: number, w: number, h: number) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);

function setup() {
  const doc = createDocument({ fps: 24, frames: 48 });
  const surface = doc.nodes.find((n) => n.type === 'surface')!.id;
  const mk = (id: string, curve: Stroke['curve']): Stroke => ({ id, kind: 'ink', surface, look: doc.looks[0].id, color: [0, 0, 0, 1], seed: 1, curve, channels: { width: { keys: [[0, 4], [1, 4]] } } });
  const outer = mk('outer', rect(0, 0, 100, 100));
  const hole = mk('hole', rect(25, 25, 50, 50));
  doc.strokes.push(outer, hole);
  const d = doc.layers[0].drawings[0];
  d.length = 48;
  d.strokes.push('outer', 'hole');
  const fill = createFillStroke({ id: 'fill', boundaries: [outer, hole], look: doc.looks[0].id, color: [1, 0, 0, 1], seed: 3 });
  doc.strokes.push(fill);
  d.strokes.push('fill');
  return { doc, outer, hole, fill };
}

function fillEntry(doc: PDDocument, cache: BakeCache, t = 0) {
  const scene = evaluateScene(doc, t);
  const es = scene.strokes.find((s) => s.stroke.id === 'fill')!;
  return { entry: cache.get(es, { doc, scene, time: t, frame: Math.floor(t) }), scene };
}

/** Covered area of fill triangles whose centroid lies in a box. */
function areaIn(data: Float32Array, all: number, x0: number, y0: number, x1: number, y1: number) {
  const count = fillTriangleSamples(data, all);
  let a = 0;
  for (let t = 0; t + 2 < count; t += 3) {
    const p = [0, 1, 2].map((k) => [data[(t + k) * SAMPLE_FLOATS + S_POS], data[(t + k) * SAMPLE_FLOATS + S_POS + 1]]);
    const cx = (p[0][0] + p[1][0] + p[2][0]) / 3, cy = (p[0][1] + p[1][1] + p[2][1]) / 3;
    if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue;
    a += Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2;
  }
  return a;
}

describe('fills in the engine', () => {
  it('draws beneath its first boundary (or above the last) in scene order', () => {
    const { doc, fill } = setup();
    expect(evaluateScene(doc, 0).strokes.map((s) => s.stroke.id)).toEqual(['fill', 'outer', 'hole']);
    fill.fill.order = 'above';
    expect(evaluateScene(doc, 0).strokes.map((s) => s.stroke.id)).toEqual(['outer', 'hole', 'fill']);
    // pure helper: unknown boundaries leave the fill where it is
    const items = [{ s: { ...fill, fill: { boundaries: ['nope'] } } as Stroke }, { s: doc.strokes[0] }];
    expect(orderFills(items, (i) => i.s, () => 0)).toEqual(items);
  });

  it('bakes outer minus hole (even-odd) and follows an edited curve', () => {
    const { doc, outer } = setup();
    const cache = new BakeCache();
    const { entry } = fillEntry(doc, cache);
    expect(entry.baked.length).toBeCloseTo(100 * 100 - 50 * 50, 0);
    expect(areaIn(entry.baked.data, entry.baked.count, 30, 30, 70, 70)).toBe(0);
    const v1 = entry.version;
    // no change: no re-bake
    expect(fillEntry(doc, cache).entry.version).toBe(v1);
    // move a boundary point (as the Edit tool's command would) and invalidate it
    outer.curve = rect(0, 0, 200, 100);
    cache.invalidate(['outer']);
    const after = fillEntry(doc, cache).entry;
    expect(after.version).toBeGreaterThan(v1);
    expect(after.baked.length).toBeCloseTo(200 * 100 - 50 * 50, 0);
  });

  it('follows a keyed transform of a boundary and shape keys', () => {
    const { doc, hole } = setup();
    const cache = new BakeCache();
    // hole keyed to slide right by 100 (out of the outer square): area grows back to outer + hole
    doc.tracks.push({ id: 'tx', target: 'hole', path: 'transform.t.0', keys: [{ t: 0, v: 0 }, { t: 10, v: 100 }] } as Track);
    hole.transform = { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' };
    expect(fillEntry(doc, cache, 0).entry.baked.length).toBeCloseTo(7500, 0);
    expect(fillEntry(doc, cache, 10).entry.baked.length).toBeCloseTo(10000 + 2500, 0);
    // shape key on the outer stroke
    doc.tracks.push({ id: 'sk', target: 'outer', path: 'shape', keys: [
      { id: 'a', t: 20, v: 0, shape: { curve: rect(0, 0, 100, 100) } },
      { id: 'b', t: 30, v: 0, shape: { curve: rect(0, 0, 100, 300) } },
    ] } as unknown as Track);
    expect(fillEntry(doc, cache, 30).entry.baked.length).toBeCloseTo(30000 + 2500, 0);
  });

  it('a deleted boundary leaves the rest of the fill; no boundaries = empty fill', () => {
    const { doc } = setup();
    const cache = new BakeCache();
    doc.strokes = doc.strokes.filter((s) => s.id !== 'hole');
    doc.layers[0].drawings[0].strokes = doc.layers[0].drawings[0].strokes.filter((id) => id !== 'hole');
    expect(fillEntry(doc, cache).entry.baked.length).toBeCloseTo(10000, 0);
    doc.strokes = doc.strokes.filter((s) => s.id !== 'outer');
    cache.invalidate(['fill']);
    const e = fillEntry(doc, cache).entry;
    expect(e.baked.count).toBe(0);
  });

  it('a hidden boundary still shapes the fill', () => {
    const { doc, hole } = setup();
    hole.visible = false;
    expect(fillEntry(doc, new BakeCache()).entry.baked.length).toBeCloseTo(7500, 0);
  });

  it('open boundaries close with a straight segment', () => {
    const { doc, outer } = setup();
    outer.curve = { ...rect(0, 0, 100, 100), closed: false };
    doc.strokes = doc.strokes.filter((s) => s.id !== 'hole');
    expect(fillEntry(doc, new BakeCache()).entry.baked.length).toBeCloseTo(10000, -1);
  });

  it('copies point at copied boundaries', () => {
    const { fill } = setup();
    const c = JSON.parse(JSON.stringify(fill)) as Stroke;
    remapFillBoundaries([c], new Map([['outer', 'outer2']]));
    expect((c.fill as { boundaries: string[] }).boundaries).toEqual(['outer2', 'hole']);
  });
});

describe('fills on tweened layers', () => {
  it('in-betweens of a fill follow the in-betweens of its outline', () => {
    const doc = createDocument({ fps: 24, frames: 20 });
    const surface = doc.nodes.find((n) => n.type === 'surface')!.id;
    const sq = (id: string, s: number): Stroke => ({ id, kind: 'ink', surface, look: doc.looks[0].id, color: [1, 1, 1, 1], seed: 1, curve: rect(0, 0, s, s), channels: {} });
    const a = sq('a', 100), b = sq('b', 200);
    doc.strokes.push(a, b, createFillStroke({ id: 'fa', boundaries: [a], look: '', color: [1, 0, 0, 1], seed: 1 }), createFillStroke({ id: 'fb', boundaries: [b], look: '', color: [1, 0, 0, 1], seed: 1 }));
    doc.layers[0].drawings = [{ id: 'd0', start: 0, length: 10, strokes: ['a', 'fa'] }, { id: 'd1', start: 10, length: 10, strokes: ['b', 'fb'] }];
    doc.layers[0].tween = { enabled: true };
    const cache = new BakeCache();
    const areas = [0, 5, 10].map((t) => {
      const scene = evaluateScene(doc, t);
      expect(scene.strokes.map((s) => s.stroke.kind)).toEqual(['fill', 'ink']);
      return cache.get(scene.strokes[0], { doc, scene, time: t, frame: t }).baked.length;
    });
    expect(areas[0]).toBeCloseTo(10000, 0);
    expect(areas[1]).toBeGreaterThan(12000);
    expect(areas[1]).toBeLessThan(38000);
    expect(areas[2]).toBeCloseTo(40000, 0);
  });
});

describe('scatterFill', () => {
  it('is deterministic, inside the area and close to the density', () => {
    const { doc } = setup();
    const { entry } = fillEntry(doc, new BakeCache());
    const o = { density: 4, jitter: 1, seed: 7, maxDots: 1e6 };
    const a = scatterFill(entry.baked.data, entry.baked.count, entry.baked.length, o);
    const b = scatterFill(entry.baked.data, entry.baked.count, entry.baked.length, o);
    expect(a.dots).toEqual(b.dots);
    expect(a.count / (7500 / 100)).toBeGreaterThan(3.2);
    expect(a.count / (7500 / 100)).toBeLessThan(4.8);
    for (let i = 0; i < a.count; i++) {
      const x = a.dots[i * 4], y = a.dots[i * 4 + 1];
      expect(x >= -1e-6 && x <= 100 + 1e-6 && y >= -1e-6 && y <= 100 + 1e-6).toBe(true);
      expect(x > 25 && x < 75 && y > 25 && y < 75).toBe(false);
    }
    const capped = scatterFill(entry.baked.data, entry.baked.count, entry.baked.length, { ...o, maxDots: 50 });
    expect(capped.count).toBeLessThanOrEqual(50);
    expect(capped.count).toBeGreaterThan(30);
  });
});
