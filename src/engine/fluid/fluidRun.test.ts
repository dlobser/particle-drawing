import { describe, expect, it } from 'vitest';
import { createDocument, createNode, newId, type PDDocument, type SceneNode, type Stroke } from '../../core';
import { pathFromPolyline } from '../../curves/bezier';
import { SAMPLE_FLOATS } from '../bake/layout';
import { bakeStroke } from '../bake/bakeStroke';
import { evaluateScene } from '../evaluate';
import '../modifiers';
import { displaceByFluid } from './apply';
import { carry, putSim, simStore } from './cache';
import { runSim } from './run';
import { fluidsForStroke } from './scene';
import { simInputs, staleFrom } from './stale';

function scene(): { doc: PDDocument; fluid: SceneNode; em: Stroke; wall: Stroke; car: Stroke } {
  const doc = createDocument({ frames: 40 });
  doc.layers[0].drawings[0].length = 40;
  const surface = doc.nodes.find((n) => n.type === 'surface')!;
  const mk = (pts: [number, number, number][], width: number): Stroke => {
    const s: Stroke = {
      id: newId('k'), kind: 'ink', surface: surface.id, look: doc.settings.defaultLook, color: [0, 0, 0, 1], seed: 1,
      curve: { type: 'bezier', closed: false, count: pts.length, points: pathFromPolyline(pts).points }, channels: { width: { keys: [[0, width], [1, width]] } },
    };
    doc.strokes.push(s);
    doc.layers[0].drawings[0].strokes.push(s.id);
    return s;
  };
  const em = mk([[-300, -200, 0], [-300, 200, 0]], 60);
  em.fluid = { role: 'emitter', direction: 'sideways' };
  const wall = mk([[150, -350, 0], [150, 350, 0]], 40);
  wall.fluid = { role: 'wall' };
  const car = mk([[-250, 0, 0], [0, 0, 0]], 10);
  const fluid = createNode('fluid', { name: 'F', parent: surface.id }) as SceneNode;
  Object.assign(fluid, { surface: surface.id, center: [0, 0], size: [1000, 800], resolution: 48, endFrame: 30, timing: 'origin', target: 'strokes',
    emitterStrength: 3000, pressureIters: 30, substeps: 1 });
  doc.nodes.push(fluid);
  return { doc, fluid, em, wall, car };
}

describe('fluid run (CPU backend) and use', () => {
  it('carries ink with the flow, never through a wall, and re-runs identically', async () => {
    const { doc, fluid, car } = scene();
    const a = await runSim(doc, fluid.id, { yieldMs: 1e9 });
    const b = await runSim(doc, fluid.id, { yieldMs: 1e9 });
    expect(a.meta.backend).toBe('cpu');
    expect(a.meta.count).toBe(31);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    // flow moves ink near the emitter, but nothing left of the wall ends up right of it
    let moved = 0;
    for (let x = -480; x < 120; x += 20) for (let y = -300; y <= 300; y += 20) {
      const [qx, qy] = carry(a, x, y, 30);
      if (Math.hypot(qx - x, qy - y) > 10) moved++;
      expect(qx).toBeLessThan(150);
    }
    expect(moved).toBeGreaterThan(10);
    // the strokes stage moves the carried line
    putSim(a);
    fluid.sim = a.meta;
    const sc = evaluateScene(doc, 30);
    const es = sc.strokes.find((s) => s.stroke.id === car.id)!;
    const hits = fluidsForStroke(doc, sc, es);
    expect(hits.map((h) => [h.strokes, h.particles])).toEqual([[true, false]]);
    const baked = bakeStroke(car);
    const before = baked.data.slice();
    expect(displaceByFluid(baked, es.model, hits.map((h) => h.fluid), 30, new Float32Array(12))).toBe(true);
    let dmax = 0;
    for (let i = 0; i < baked.count; i++) dmax = Math.max(dmax, Math.abs(baked.data[i * SAMPLE_FLOATS] - before[i * SAMPLE_FLOATS]));
    expect(dmax).toBeGreaterThan(5);
    // marked strokes are not carried by default
    const em = sc.strokes.find((s) => s.stroke.fluid !== undefined)!;
    expect(fluidsForStroke(doc, sc, em)).toEqual([]);
    simStore.clear();
  }, 30000);

  it('stale from the edited emitter, start for settings', () => {
    const { doc, fluid, em } = scene();
    doc.layers[0].drawings.push({ id: 'd2', start: 12, length: 10, strokes: [] });
    const before = simInputs(doc, fluid, false);
    expect(staleFrom(before, simInputs(doc, fluid, false), 0)).toBeNull();
    em.fluid = { role: 'emitter', direction: 'outward' };
    expect(staleFrom(before, simInputs(doc, fluid, false), 0)).toBe(0);
    // move the emitter into a later drawing: stale from that drawing's start at the earliest affected
    const d0 = doc.layers[0].drawings[0];
    d0.strokes.splice(d0.strokes.indexOf(em.id), 1);
    doc.layers[0].drawings[1].strokes.push(em.id);
    const b2 = simInputs(doc, fluid, false);
    em.fluid = { role: 'emitter', direction: 'along' };
    expect(staleFrom(b2, simInputs(doc, fluid, false), 0)).toBe(12);
    // render-only settings do not make it stale
    fluid.strength = 2;
    expect(staleFrom(simInputs(doc, fluid, false), (() => { fluid.strength = 3; return simInputs(doc, fluid, false); })(), 0)).toBeNull();
    fluid.viscosity = 3;
    expect(staleFrom(b2, simInputs(doc, fluid, false), 5)).toBe(5);
  });
});
