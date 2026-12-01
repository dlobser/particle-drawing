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
