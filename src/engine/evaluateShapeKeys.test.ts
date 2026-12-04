import { afterEach, describe, expect, it } from 'vitest';
import { createDocument, type Stroke, type Track } from '../core';
import { applyMorph } from '../core/tween';
import { evaluateScene, setEvaluationOverrides } from './evaluate';
import './tween/expand'; // registers the morph / tween scene expander

const line = (y: number) => [0, y, 0, 0, y, 0, 0, y, 0, 100, y, 0, 100, y, 0, 100, y, 0];
const curve = (y: number) => ({ type: 'bezier' as const, closed: false, count: 2, points: line(y) });

function setup() {
  const doc = createDocument({ fps: 24, frames: 48 });
  const s: Stroke = {
    id: 's1', kind: 'ink', surface: doc.nodes[1].id, look: doc.looks[0].id, color: [0, 0, 0, 1], seed: 1,
    curve: curve(-10), channels: { width: { keys: [[0, 8], [1, 8]] } },
  };
  doc.strokes.push(s);
  doc.layers[0].drawings[0].strokes.push(s.id);
  doc.layers[0].drawings[0].length = 48;
  const tr: Track = { id: 'trS', target: 's1', path: 'shape', keys: [
    { id: 'a', t: 0, v: 0, shape: { curve: curve(0) } },
    { id: 'b', t: 12, v: 0, shape: { curve: curve(100) } },
  ] as unknown as Track['keys'] };
  doc.tracks.push(tr);
  return { doc, s, tr };
}
const yAt = (doc: ReturnType<typeof setup>['doc'], t: number) => evaluateScene(doc, t).strokes.find((x) => x.stroke.id === 's1')!.stroke.curve.points[1];

afterEach(() => setEvaluationOverrides(null));

describe('evaluateScene with shape keys', () => {
  it('evaluates the shape per frame (sub-frames too), holds outside, leaves the document alone', () => {
    const { doc, s } = setup();
    expect(yAt(doc, 0)).toBe(0);
    expect(yAt(doc, 6)).toBeCloseTo(50, 9);
    expect(yAt(doc, 6.5)).toBeGreaterThan(yAt(doc, 6));
    expect(yAt(doc, 30)).toBe(100);
    expect(s.curve.points[1]).toBe(-10);
    const es = evaluateScene(doc, 30).strokes[0];
    expect(es.animated).toBe(true);
    expect(es.stroke.__bakeKey).toBe(evaluateScene(doc, 40).strokes[0].stroke.__bakeKey);
    expect(es.stroke.__bakeKey).not.toBe(evaluateScene(doc, 5).strokes[0].stroke.__bakeKey);
  });

  it('a pending shape shows only at its frame', () => {
    const { doc } = setup();
    setEvaluationOverrides(() => ({ frame: 6, list: [{ target: 's1', path: 'shape', value: { curve: curve(7) } }] }));
    expect(yAt(doc, 6)).toBe(7);
    expect(yAt(doc, 5)).not.toBe(7);
  });

  it('a muted shape track does not apply; the stroke shows its own curve', () => {
    const { doc, tr } = setup();
    tr.mute = true;
    expect(yAt(doc, 6)).toBe(-10);
  });

  it('morph targets blend from the keyed shape', () => {
    const { doc, s } = setup();
    s.morph = { value: 0.5, targets: [{ curve: curve(200), channels: {}, color: [0, 0, 0, 1] }] };
    const ev = evaluateScene(doc, 12).strokes[0].stroke;
    // the scene expander replaced it with the blend of (shape at frame 12 = 100) and the target (200)
    expect(ev.curve.points[1]).toBeCloseTo(150, 6);
    expect(applyMorph({ ...s, curve: curve(100) }).curve.points[1]).toBeCloseTo(150, 6);
  });
});
