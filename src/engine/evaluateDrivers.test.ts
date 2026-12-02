import { describe, expect, it } from 'vitest';
import { createDocument, createNode, type Stroke } from '../core';
import { createDriver } from '../core/drivers';
import { bakeAffectingTrackPaths } from './bake/bakeKey';
import { evaluateScene } from './evaluate';

function setup() {
  const doc = createDocument({ fps: 24, frames: 48 });
  const s: Stroke = {
    id: 's1', kind: 'ink', surface: doc.nodes[1].id, look: doc.looks[0].id, color: [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed: false, count: 2, points: [0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 0, 100, 0, 0, 100, 0, 0] },
    channels: { width: { keys: [[0, 8], [1, 8]] } },
  };
  doc.strokes.push(s);
  doc.layers[0].drawings[0].strokes.push(s.id);
  const force = createNode('force', { name: 'Swirl', kind: 'swirl', strength: 3 });
  doc.nodes.push(force);
  return { doc, s, force };
}

describe('evaluateScene with drivers', () => {
  it('applies driver stacks to node and stroke copies and leaves the document alone', () => {
    const { doc, force } = setup();
    doc.drivers = [
      { id: 'e1', target: force.id, path: 'strength', stack: [createDriver('wave', { shape: 'square', period: 24, amount: 2 })] },
      { id: 'e2', target: 's1', path: 'channelMul.width', stack: [createDriver('expression', { expr: 'frame / 12' })] },
    ];
    const sc = evaluateScene(doc, 6);
    expect((sc.nodes.get(force.id) as unknown as { strength: number }).strength).toBe(5);
    const es = sc.strokes.find((x) => x.stroke.id === 's1')!;
    expect(es.animated).toBe(true);
    expect(es.stroke.channels.width.keys[0][1]).toBeCloseTo(4); // 8 x 0.5
    expect(doc.strokes[0].channels.width.keys[0][1]).toBe(8);
    expect((doc.nodes.find((n) => n.id === force.id) as unknown as { strength: number }).strength).toBe(3);
    // the bake fingerprint sees the driven path, so the stroke re-bakes when it changes
    expect(bakeAffectingTrackPaths(doc, {}).get('s1')).toContain('channelMul.width');
  });
  it('a static channel multiplier scales the evaluated channels', () => {
    const { doc, s } = setup();
    s.channelMul = { width: 3 };
    const es = evaluateScene(doc, 0).strokes[0];
    expect(es.stroke.channels.width.keys[1][1]).toBe(24);
  });
});
