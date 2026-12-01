import { describe, expect, it } from 'vitest';
import { createDocument, createNode, type SceneNode, type Stroke } from '../../core';
import { buildTree, flatten, similarStrokes, strokesInGroup, wouldCycle } from './model';

function doc() {
  const d = createDocument();
  const surf = d.nodes.find((n) => n.type === 'surface')!;
  const g1 = createNode<SceneNode>('group', { name: 'hair' });
  const g2 = createNode<SceneNode>('group', { name: 'curl', parent: g1.id });
  d.nodes.push(g1, g2);
  const mk = (id: string, group?: string, look = d.looks[0].id): Stroke => ({
    id, kind: 'ink', surface: surf.id, look, color: [0, 0, 0, 1], seed: 1, group,
    curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {},
  });
  d.strokes.push(mk('a', g2.id), mk('b'), mk('c', undefined, d.looks[1].id));
  d.layers[0].drawings[0].strokes.push('a', 'b', 'c');
  return { d, g1, g2, surf };
}

describe('outliner model', () => {
  it('by layer nests strokes under their groups', () => {
    const { d, g1, g2 } = doc();
    const rows = flatten(buildTree(d, { mode: 'layer', allDrawings: false, frame: 0 }), new Set());
    const labels = rows.map((r) => `${'-'.repeat(r.depth)}${r.item.label}`);
    const i = labels.findIndex((l) => l.endsWith('hair'));
    expect(labels[i + 1]).toMatch(/curl$/);
    expect(labels[i + 2]).toMatch(/Stroke 0001$/);
    expect(strokesInGroup(d, g1.id)).toEqual(['a']);
    expect(wouldCycle(d, g1.id, g2.id)).toBe(true);
    expect(wouldCycle(d, g2.id, null)).toBe(false);
  });

  it('by surface lists strokes under their surface; search keeps parents', () => {
    const { d, surf } = doc();
    const tree = buildTree(d, { mode: 'surface', allDrawings: true, frame: 0 });
    const s = tree.find((t) => t.id === surf.id)!;
    expect(s.children.some((c) => c.id === 'b')).toBe(true);
    const rows = flatten(tree, new Set(), '0003');
    expect(rows.map((r) => r.item.label)).toContain('Stroke 0003');
    expect(rows.some((r) => r.item.id === surf.id)).toBe(true);
  });

  it('select similar by look', () => {
    const { d } = doc();
    expect(similarStrokes(d, d.strokes[0], 'look', 0).sort()).toEqual(['a', 'b']);
    expect(similarStrokes(d, d.strokes[0], 'frame', 0)).toHaveLength(3);
  });
});
