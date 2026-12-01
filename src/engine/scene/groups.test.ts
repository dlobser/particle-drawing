import { describe, expect, it } from 'vitest';
import { createDocument } from '../../core/defaults';
import type { SceneNode, Stroke, Transform, Vec3 } from '../../core/types';
import { evaluateScene } from '../evaluate';
import { evaluateHierarchy, strokeParentMatrix } from './hierarchy';
import { composeTransform, m4, m4inv, m4mul, matrixToTransform, transformPoint } from './xform';

const T = (t: Vec3, r: Vec3 = [0, 0, 0], s: Vec3 = [1, 1, 1]): Transform => ({ t, r, s, order: 'XYZ' });
const node = (id: string, type: string, parent: string | null, transform: Transform): SceneNode => ({ id, type, name: id, parent, transform });
const stroke = (id: string, surface: string, group?: string, extra: Record<string, unknown> = {}): Stroke => ({
  id, kind: 'ink', surface, look: '', color: [0, 0, 0, 1], seed: 1, channels: {},
  curve: { type: 'bezier', closed: false, count: 1, points: [10, 0, 0, 10, 0, 0, 10, 0, 0] }, group, ...extra,
});

const close = (a: ArrayLike<number>, b: ArrayLike<number>, eps = 1e-6) => {
  for (let i = 0; i < b.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(eps);
};

function hier(nodes: SceneNode[], strokes: Stroke[] = []) {
  return evaluateHierarchy({ nodes: new Map(nodes.map((n) => [n.id, n])), strokes: new Map(strokes.map((s) => [s.id, s])), time: 0, fps: 24 });
}

describe('groups carry strokes', () => {
  it('a group at rest changes nothing', () => {
    const nodes = [node('surf', 'surface', null, T([5, 0, 0])), node('g', 'group', null, T([0, 0, 0]))];
    const h = hier(nodes);
    close(h.strokeModel(stroke('a', 'surf', 'g')), h.worldOf('surf'));
  });

  it('moving / rotating a root group moves its strokes (group x surface)', () => {
    const nodes = [node('surf', 'surface', null, T([5, 0, 0])), node('g', 'group', null, T([0, 100, 0], [0, 0, 90]))];
    const h = hier(nodes);
    const p = transformPoint(h.strokeModel(stroke('a', 'surf', 'g')), [10, 0, 0]);
    // surface: (15,0,0); group rotates 90 about z -> (0,15,0); then +100 y
    close(p, [0, 115, 0]);
  });

  it('a surface inside the group is not moved twice', () => {
    const nodes = [node('g', 'group', null, T([0, 50, 0])), node('surf', 'surface', 'g', T([5, 0, 0]))];
    const h = hier(nodes);
    close(transformPoint(h.strokeModel(stroke('a', 'surf', 'g')), [0, 0, 0]), [5, 50, 0]);
  });

  it('a group inside the surface adds its relative transform', () => {
    const nodes = [node('surf', 'surface', null, T([5, 0, 0])), node('g', 'group', 'surf', T([0, 7, 0]))];
    const h = hier(nodes);
    close(transformPoint(h.strokeModel(stroke('a', 'surf', 'g')), [0, 0, 0]), [5, 7, 0]);
  });

  it('nested groups compose', () => {
    const nodes = [node('surf', 'surface', null, T([0, 0, 0])), node('outer', 'group', null, T([1, 0, 0])), node('inner', 'group', 'outer', T([0, 2, 0]))];
    const h = hier(nodes);
    close(transformPoint(h.strokeModel(stroke('a', 'surf', 'inner')), [0, 0, 0]), [1, 2, 0]);
  });

  it('keep world: compensating the stroke transform leaves the stroke in place', () => {
    const nodes = [node('surf', 'surface', null, T([5, 0, 0])), node('g', 'group', null, T([3, 4, 0], [0, 0, 30], [2, 2, 2]))];
    const map = new Map(nodes.map((n) => [n.id, n]));
    const h = hier(nodes);
    const before = stroke('a', 'surf');
    const oldModel = h.strokeModel(before);
    const parent = strokeParentMatrix(map, { ...before, group: 'g' }, h.worldOf);
    const own = matrixToTransform(m4mul(m4inv(parent), oldModel));
    const after = stroke('a', 'surf', 'g', { transform: own });
    close(m4mul(parent, composeTransform(own)), oldModel, 1e-6);
    close(transformPoint(h.strokeModel(after), [10, 0, 0]), transformPoint(oldModel, [10, 0, 0]), 1e-6);
  });

  it('evaluateScene follows keyed group rotation', () => {
    const doc = createDocument({ frames: 48 });
    const surf = doc.nodes.find((n) => n.type === 'surface')!;
    const g = node('grp', 'group', null, T([0, 0, 0]));
    doc.nodes.push(g);
    const s = stroke('s1', surf.id, 'grp');
    doc.strokes.push(s);
    doc.layers[0].drawings[0].strokes.push('s1');
    doc.tracks.push({ target: 'grp', path: 'transform.r.2', keys: [{ t: 0, v: 0 }, { t: 24, v: 90 }] } as never);
    const at0 = evaluateScene(doc, 0).strokes[0].model;
    const at24 = evaluateScene(doc, 24).strokes[0].model;
    close(transformPoint(at0, [10, 0, 0]), [10, 0, 0]);
    close(transformPoint(at24, [10, 0, 0]), [0, 10, 0], 1e-5);
    // strokeParentWorld agrees with the stroke model when there is no own transform
    close(evaluateScene(doc, 24).strokeParentWorld(s), at24);
    expect(m4()).toBeTruthy();
  });
});

describe('group reveal', () => {
  it('sequence shares run one after another, with overlap', async () => {
    const { sequenceShare } = await import('../evaluate');
    expect(sequenceShare(0, 0, 3)).toBe(0);
    expect(sequenceShare(1 / 3, 0, 3)).toBeCloseTo(1);
    expect(sequenceShare(1 / 3, 1, 3)).toBeCloseTo(0);
    expect(sequenceShare(0.5, 1, 3)).toBeCloseTo(0.5);
    expect(sequenceShare(1, 2, 3)).toBe(1);
    // overlap 0.5: the second starts half way through the first
    expect(sequenceShare(0.25, 1, 2, 0.5)).toBeCloseTo(0);
    expect(sequenceShare(1, 1, 2, 0.5)).toBe(1);
  });

  it('a keyed group head drives its strokes in drawn order', () => {
    const doc = createDocument({ frames: 48 });
    const surf = doc.nodes.find((n) => n.type === 'surface')!;
    doc.nodes.push({ ...node('grp', 'group', null, T([0, 0, 0])), reveal: { head: 0 } } as SceneNode);
    for (const id of ['a', 'b']) {
      doc.strokes.push(stroke(id, surf.id, 'grp'));
      doc.layers[0].drawings[0].strokes.push(id);
    }
    doc.tracks.push({ target: 'grp', path: 'reveal.head', keys: [{ t: 0, v: 0 }, { t: 20, v: 1 }] } as never);
    const heads = (t: number) => evaluateScene(doc, t).strokes.map((s) => (s.stroke.reveal as { head: number }).head);
    expect(heads(0)).toEqual([0, 0]);
    const mid = heads(10);
    expect(mid[0]).toBeCloseTo(1, 1);
    expect(mid[1]).toBeLessThan(0.2);
    expect(heads(20)).toEqual([1, 1]);
    // the document is untouched
    expect(doc.strokes[0].reveal).toBeUndefined();
  });
});
