import { describe, expect, it } from 'vitest';
import { createDocument, type PDDocument, type Stroke } from '../../core';
import { evaluateScene } from '../../engine/evaluate';
import { shapeSamples } from '../../core/tween';
import {
  bakeTween, buildBouncingBall, centroidTrack, circleStroke, enableTween, generateBlends, makeKeyFromInbetween, morphTargetFrom,
  placeBlends, removeTween, setKeyType, withMorphTargets,
} from './model';

function setup() {
  const doc = createDocument({ fps: 24, frames: 48, exposure: 1 });
  const surface = doc.nodes.find((n) => n.type === 'surface')!.id;
  const look = doc.looks[0].id;
  return { doc, surface, look };
}

const pose = (doc: PDDocument, f: number, li: number) =>
  evaluateScene(doc, f).strokes.filter((e) => e.layerIndex === li).map((e) => ({ curve: e.stroke.curve, channels: e.stroke.channels, color: e.stroke.color }));

describe('tween editing', () => {
  it('bouncing ball: eases at the top, constant-speed impact; a linear top makes a corner', () => {
    const { doc, surface, look } = setup();
    const layer = buildBouncingBall(doc, surface, look);
    const li = doc.layers.indexOf(layer);
    const track = centroidTrack(doc, layer.id, 0, 24);
    expect(track).toHaveLength(25);
    const y = track.map((p) => p.y);
    const dy = y.slice(1).map((v, i) => v - y[i]);
    // up: slowing to ~0 at the apex; down: speeding up; symmetric
    expect(Math.abs(dy[11])).toBeLessThan(Math.abs(dy[0]) / 8);
    expect(dy[0]).toBeGreaterThan(dy[5]);
    expect(dy[23]).toBeCloseTo(-dy[0], 3);
    setKeyType(doc, layer.id, layer.drawings[1].id, 'linear');
    const lin = centroidTrack(doc, layer.id, 0, 24).map((p) => p.y);
    const dl = lin.slice(1).map((v, i) => v - lin[i]);
    for (let i = 0; i < 12; i++) expect(dl[i]).toBeCloseTo(dl[0], 6);
    expect(li).toBeGreaterThan(0);
  });

  it('bake to drawings equals live evaluation, and the tween keeps keys after remove', () => {
    const { doc, surface, look } = setup();
    const layer = buildBouncingBall(doc, surface, look);
    const li = doc.layers.indexOf(layer);
    const live = [3, 7, 12, 17, 22].map((f) => pose(doc, f, li));
    expect(bakeTween(doc, layer.id)).toBe(22);
    const baked = [3, 7, 12, 17, 22].map((f) => pose(doc, f, li));
    expect(JSON.stringify(baked)).toBe(JSON.stringify(live));
    expect(layer.drawings.filter((d) => d.tweenBaked)).toHaveLength(22);
    removeTween(doc, layer.id);
    expect(layer.tween).toBeUndefined();
    expect(layer.drawings).toHaveLength(25);
  });

  it('make key from in-between splits the segment and keeps the motion continuous', () => {
    const { doc, surface, look } = setup();
    const layer = buildBouncingBall(doc, surface, look);
    const li = doc.layers.indexOf(layer);
    const before = pose(doc, 6, li);
    const d = makeKeyFromInbetween(doc, layer.id, 6)!;
    expect(d.start).toBe(6);
    expect(d.strokes).toHaveLength(1);
    // the new key shows exactly the in-between it was made from
    expect(JSON.stringify(pose(doc, 6, li).map((p) => p.color))).toBe(JSON.stringify(before.map((p) => p.color)));
    const yAt = (f: number) => centroidTrack(doc, layer.id, f, f)[0].y;
    expect(yAt(5)).toBeLessThan(yAt(6));
    expect(yAt(7)).toBeGreaterThan(yAt(6));
  });

  it("owner's workflow on a document: draw 3, new drawing at 12, draw 3, tween on", () => {
    const { doc, surface, look } = setup();
    const L = doc.layers[0];
    const mk = (x: number, y: number) => circleStroke(x, y, 20 + y / 10, surface, look, [0, 0, 0, 1]);
    const a = [mk(0, 0), mk(0, 100), mk(0, 200)];
    const b = [mk(300, 0), mk(300, 100), mk(300, 200)];
    for (const s of [...a, ...b]) doc.strokes.push(s);
    L.drawings = [{ id: 'k0', start: 0, length: 1, strokes: a.map((s) => s.id) }, { id: 'k1', start: 12, length: 1, strokes: b.map((s) => s.id) }];
    expect(evaluateScene(doc, 5).strokes).toHaveLength(0);
    enableTween(doc, L.id);
    let prev = [-1e9, -1e9, -1e9];
    for (let f = 1; f <= 11; f++) {
      const ss = evaluateScene(doc, f).strokes;
      expect(ss).toHaveLength(3);
      ss.forEach((es, i) => {
        const pts = shapeSamples(es.stroke.curve).samples.pts;
        const cx = pts.reduce((m, p) => m + p[0] / pts.length, 0);
        expect(cx).toBeGreaterThan(prev[i]);
        prev[i] = cx;
      });
    }
  });

  it('morph target and generated blends', () => {
    const { doc, surface, look } = setup();
    const a = circleStroke(0, 0, 50, surface, look, [1, 0, 0, 1]);
    const b = circleStroke(200, 0, 100, surface, look, [0, 0, 1, 1]);
    doc.strokes.push(a, b);
    doc.layers[0].drawings[0].strokes.push(a.id);
    a.morph = withMorphTargets(a, [morphTargetFrom(doc, a, b, 0)]);
    (a.morph as { value: number }).value = 0.5;
    const es = evaluateScene(doc, 0).strokes.find((e) => e.stroke.id === a.id)!;
    const pts = shapeSamples(es.stroke.curve).samples.pts;
    const cx = pts.reduce((m, p) => m + p[0] / pts.length, 0);
    expect(cx).toBeCloseTo(100, 0);
    const gen = generateBlends(doc, a as Stroke, b, { count: 3, spacing: 'even', channels: true, placement: 'spread', group: false }, 0);
    expect(gen).toHaveLength(3);
    expect(gen[0].raw).toBeUndefined();
    placeBlends(doc, doc.layers[0].id, a, gen, 'spread', 0);
    expect(doc.layers[0].drawings.map((d) => d.start).sort((x, y) => x - y)).toEqual([0, 1, 2, 3]);
  });
});
