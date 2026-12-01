import { describe, expect, it } from 'vitest';
import { createDocument, newId, type Stroke, type Track } from '../../core';
import { pathFromPolyline } from '../../curves/bezier';
import { evaluateScene } from '../evaluate';
import { BakeCache } from './cache';
import { isBakeAffectingPath } from './bakeKey';

function stroke(): Stroke {
  const path = pathFromPolyline([[0, 0, 0], [100, 0, 0], [200, 50, 0]]);
  return {
    id: newId('k'), kind: 'ink', surface: '', look: '', color: [1, 0, 0, 1], seed: 5,
    curve: { type: 'bezier', closed: false, count: 3, points: path.points },
    channels: { width: { keys: [[0, 10], [1, 10]] } },
    transform: { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' },
  };
}

function track(target: string, path: string, a: number, b: number): Track {
  return { id: newId('tr'), target, path, keys: [{ t: 0, v: a }, { t: 10, v: b }] };
}

function setup(paths: [string, number, number][]) {
  const doc = createDocument();
  const s = stroke();
  doc.strokes.push(s);
  doc.layers[0].drawings[0].strokes.push(s.id);
  for (const [p, a, b] of paths) doc.tracks.push(track(s.id, p, a, b));
  const cache = new BakeCache();
  const bakesAt = (t: number) => {
    const scene = evaluateScene(doc, t);
    cache.bakesThisFrame = 0;
    for (const es of scene.strokes) cache.get(es, { doc, scene, time: t, frame: scene.frame });
    return cache.bakesThisFrame;
  };
  return { bakesAt };
}

describe('bake fingerprint', () => {
  it('classifies paths', () => {
    expect(isBakeAffectingPath('transform.t.0')).toBe(false);
    expect(isBakeAffectingPath('reveal.head')).toBe(false);
    expect(isBakeAffectingPath('dash.offset')).toBe(false);
    expect(isBakeAffectingPath('color.0')).toBe(true);
    expect(isBakeAffectingPath('curve.points.3')).toBe(true);
  });

  it('never re-bakes a stroke animated only by transform, reveal and dash', () => {
    const { bakesAt } = setup([['transform.t.0', 0, 100], ['reveal.head', 0, 1], ['dash.offset', 0, 5]]);
    expect(bakesAt(0)).toBe(1);
    for (let f = 1; f < 10; f++) expect(bakesAt(f)).toBe(0);
  });

  it('re-bakes when a keyed bake input changes, not when it holds', () => {
    const { bakesAt } = setup([['color.0', 0, 1]]);
    expect(bakesAt(0)).toBe(1);
    expect(bakesAt(0)).toBe(0);
    expect(bakesAt(5)).toBe(1);
    expect(bakesAt(5)).toBe(0);
    // past the last key the value holds: one bake to reach it, then none
    expect(bakesAt(20)).toBe(1);
    expect(bakesAt(21)).toBe(0);
  });
});
