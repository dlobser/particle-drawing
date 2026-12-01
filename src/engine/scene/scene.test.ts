import { describe, expect, it } from 'vitest';
import type { SceneNode, Stroke, Transform, Vec3 } from '../../core/types';
import { identityView, computeViewProjection, worldToCanvas, type CameraState } from '../camera';
import { eulerToMat3, mat3ToEuler, eulerNearest, ROTATION_ORDERS } from './euler';
import { depthMoveWorld, localFromWorld, reparentMatrix, transformPointArray } from './depth';
import { evaluateHierarchy } from './hierarchy';
import { CylinderShape, intersectSurface, PlaneShape, SphereShape, wrapPoint } from './surfaces';
import { composeTransform, getTranslation, m4, m4mul, matrixToTransform, setPivotKeepWorld, transformPoint, axisOf } from './xform';

const close = (a: ArrayLike<number>, b: ArrayLike<number>, eps = 1e-6) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(eps);
};

const T = (t: Vec3, r: Vec3 = [0, 0, 0], s: Vec3 = [1, 1, 1], order: Transform['order'] = 'XYZ'): Transform => ({ t, r, s, order });
const node = (id: string, parent: string | null, transform: Transform, extra: Record<string, unknown> = {}): SceneNode => ({ id, type: 'group', name: id, parent, transform, ...extra });

describe('euler', () => {
  it('round-trips every rotation order', () => {
    for (const order of ROTATION_ORDERS) {
      for (const r of [[10, 20, 30], [-70, 45, 160], [0, 89.9, 0], [120, -30, -95]] as Vec3[]) {
        const m = eulerToMat3(r, order);
        const back = mat3ToEuler(m, order);
        const m2 = eulerToMat3(back, order);
        close(m.flat(), m2.flat(), 1e-9);
      }
    }
  });
  it('XYZ means X first (matrix Rz Ry Rx)', () => {
    const m = eulerToMat3([90, 0, 90], 'XYZ');
    // X then Z: +Y -> +Z (rot X 90) -> +Z (rot Z keeps Z)
    const y = [m[0][1], m[1][1], m[2][1]];
    close(y, [0, 0, 1], 1e-12);
  });
  it('picks the Euler triple nearest the previous one', () => {
    const e = eulerNearest([10, 20, 30], [370, 20, 30]);
    close(e, [370, 20, 30]);
  });
});

describe('transforms', () => {
  it('matrix -> transform -> matrix keeps the matrix (with pivot)', () => {
    const t = { ...T([5, -3, 2], [30, 40, 50], [2, 3, 0.5], 'ZXY'), pivot: [1, 2, 3] } as Transform;
    const m = composeTransform(t);
    const back = matrixToTransform(m, t);
    close(composeTransform(back), m, 1e-9);
    close(back.r, t.r, 1e-6);
  });
  it('moving the pivot keeps the object in place', () => {
    const t = T([5, 0, 0], [0, 45, 0], [2, 2, 2]);
    const moved = setPivotKeepWorld(t, [10, 0, 0]);
    close(composeTransform(moved), composeTransform(t), 1e-9);
  });
});

describe('hierarchy and constraints', () => {
  it('world = parent.world x local through nested groups', () => {
    const nodes = new Map<string, SceneNode>([
      ['a', node('a', null, T([10, 0, 0], [0, 90, 0]))],
      ['b', node('b', 'a', T([0, 0, 5]))],
      ['c', node('c', 'b', T([1, 0, 0], [0, 0, 0], [2, 2, 2]))],
    ]);
    const h = evaluateHierarchy({ nodes, strokes: new Map(), time: 0, fps: 24 });
    // a rotates 90 about Y: local +Z -> world +X
    close(getTranslation(h.worldOf('b')), [15, 0, 0]);
    close(transformPoint(h.worldOf('c'), [1, 0, 0]), [15, 0, -3]);
  });

  it('look-at aims -Z at the target, even while riding a spinning group', () => {
    const nodes = new Map<string, SceneNode>([
      ['spin', node('spin', null, T([0, 0, 0], [0, 73, 0]))],
      ['cam', node('cam', 'spin', T([0, 0, 100]), { constraints: { lookAt: { target: 'tgt' } } })],
      ['tgt', node('tgt', null, T([5, 7, -3]))],
    ]);
    const h = evaluateHierarchy({ nodes, strokes: new Map(), time: 0, fps: 24 });
    const w = h.worldOf('cam');
    const fwd = axisOf(w, 2).map((v) => -v);
    const to = getTranslation(h.worldOf('tgt'));
    const pos = getTranslation(w);
    const dir = [to[0] - pos[0], to[1] - pos[1], to[2] - pos[2]];
    const l = Math.hypot(...dir);
    close(fwd, dir.map((v) => v / l), 1e-9);
    // up stays as close to +Y as possible: camera x axis horizontal
    expect(Math.abs(axisOf(w, 0)[1])).toBeLessThan(1e-9);
  });

  it('weighted parent blends between rigs; position-only keeps rotation', () => {
    const nodes = new Map<string, SceneNode>([
      ['A', node('A', null, T([0, 0, 0]))],
      ['B', node('B', null, T([100, 0, 0], [0, 90, 0]))],
      ['n', node('n', 'A', T([0, 0, 0]), { constraints: { parent: { target: 'B', weight: 0.5 } } })],
      ['p', node('p', null, T([0, 0, 0], [10, 0, 0]), { constraints: { parent: { target: 'B', mode: 'position' } } })],
    ]);
    const h = evaluateHierarchy({ nodes, strokes: new Map(), time: 0, fps: 24 });
    close(getTranslation(h.worldOf('n')), [50, 0, 0]);
    close(getTranslation(h.worldOf('p')), [100, 0, 0]);
    close(axisOf(h.worldOf('p'), 0), [1, 0, 0], 1e-9);
  });

  it('follow path puts the node on the stroke and faces along it', () => {
    const stroke = {
      id: 'k', kind: 'ink', surface: 'surf', look: '', color: [0, 0, 0, 1], seed: 1, channels: {},
      curve: { type: 'bezier', closed: false, count: 2, points: [0, 0, 0, 0, 0, 0, 10, 0, 0, 30, 0, 0, 20, 0, 0, 30, 0, 0] },
    } as unknown as Stroke;
    const nodes = new Map<string, SceneNode>([
      ['surf', node('surf', null, T([0, 0, -50]))],
      ['cam', node('cam', null, T([0, 0, 0]), { constraints: { path: { target: 'k', u: 0.5, face: true } } })],
    ]);
    const h = evaluateHierarchy({ nodes, strokes: new Map([['k', stroke]]), time: 0, fps: 24 });
    const w = h.worldOf('cam');
    close(getTranslation(w), [15, 0, -50], 1e-3);
    close(axisOf(w, 2).map((v) => -v), [1, 0, 0], 1e-6);
  });

  it('cycles do not hang', () => {
    const nodes = new Map<string, SceneNode>([
      ['a', node('a', 'b', T([1, 0, 0]))],
      ['b', node('b', 'a', T([1, 0, 0]))],
    ]);
    expect(() => evaluateHierarchy({ nodes, strokes: new Map(), time: 0, fps: 24 })).not.toThrow();
  });
});

describe('surfaces', () => {
  it('plane: linear solve, rejects hits behind the ray', () => {
    const p = new PlaneShape();
    const h = p.intersect({ origin: [3, 4, 10], dir: [0, 0, -1] })!;
    close(h.point, [3, 4, 0]);
    expect(p.intersect({ origin: [0, 0, 10], dir: [0, 0, 1] })).toBeNull();
  });
  it('sphere: outside nearest, inside far, silhouette fallback', () => {
    const ray = { origin: [0, 0, 5] as Vec3, dir: [0, 0, -1] as Vec3 };
    close(new SphereShape('outside').intersect(ray)!.point, [0, 0, 1]);
    close(new SphereShape('outside').intersect(ray)!.normal, [0, 0, 1]);
    const inside = new SphereShape('inside').intersect(ray)!;
    close(inside.point, [0, 0, -1]);
    close(inside.normal, [0, 0, 1]);
    const miss = { origin: [2, 0, 5] as Vec3, dir: [0, 0, -1] as Vec3 };
    expect(new SphereShape().intersect(miss)).toBeNull();
    const sil = new SphereShape().closestToRay(miss)!;
    close(sil.point, [1, 0, 0]);
    expect(sil.silhouette).toBe(true);
  });
  it('cylinder: tube, caps, height limits', () => {
    const c = new CylinderShape('outside', 'capped', 2);
    close(c.intersect({ origin: [5, 1, 0], dir: [-1, 0, 0] })!.point, [1, 1, 0]);
    close(c.intersect({ origin: [0, 10, 0.5], dir: [0, -1, 0] })!.point, [0, 2, 0.5]);
    expect(new CylinderShape('outside', 'open', 2).intersect({ origin: [5, 3, 0], dir: [-1, 0, 0] })).toBeNull();
    close(new CylinderShape('inside').intersect({ origin: [0, 0, 0], dir: [1, 0, 0] })!.normal, [-1, 0, 0]);
  });
  it('non-uniform scale and rotation come from the matrix', () => {
    // egg: sphere scaled (100, 200, 50), rotated 90 about Y, moved
    const world = composeTransform(T([10, 0, -500], [0, 90, 0], [100, 200, 50]));
    const hit = intersectSurface({ shape: 'sphere' }, world, { origin: [10, 0, 0], dir: [0, 0, -1] })!;
    // after rotating 90 about Y, local X (scale 100) points along world -Z
    close(hit.world, [10, 0, -400], 1e-6);
    close(hit.worldNormal, [0, 0, 1], 1e-9);
    const tilted = intersectSurface({ shape: 'cylinder' }, composeTransform(T([0, 0, 0], [0, 0, 90], [30, 1, 30])), { origin: [0, 0, 100], dir: [0, 0, -1] })!;
    close(tilted.world, [0, 0, 30], 1e-6);
  });
  it('wrap maps the plane origin to the front of a sphere and back', () => {
    close(wrapPoint([0, 0, 0], 'plane', 'sphere', 100), [0, 0, 1]);
    const q = wrapPoint([30, 20, 0], 'plane', 'sphere', 100);
    close(wrapPoint(q, 'sphere', 'plane', 100), [30, 20, 0], 1e-9);
  });
});

describe('depth and re-parenting', () => {
  const cam: CameraState = { projection: 'perspective', world: composeTransform(T([0, 0, 1000], [10, 20, 0])) as never, fovY: 0.8, orthoHeight: 1080, near: 1, far: 1e6 };
  const size = { frameW: 1920, frameH: 1080, canvasW: 1600, canvasH: 900 };
  const vp = computeViewProjection(cam, identityView(), size);

  it('depth move with compensation keeps the screen position', () => {
    const surf = composeTransform(T([30, -20, 0], [0, 15, 0]));
    const pts: Vec3[] = [[0, 0, 0], [100, 50, 0], [-200, 80, 0]];
    const before = pts.map((p) => worldToCanvas(transformPoint(surf, p), vp, size)!);
    const pivot = getTranslation(surf);
    const moved = depthMoveWorld(surf, pivot, { world: cam.world, projection: 'perspective' }, 2500, true);
    const after = pts.map((p) => worldToCanvas(transformPoint(moved, p), vp, size)!);
    for (let i = 0; i < pts.length; i++) close(before[i].slice(0, 2), after[i].slice(0, 2), 1e-3);
    const camPos = getTranslation(cam.world);
    expect(Math.hypot(...getTranslation(moved).map((v, i) => v - camPos[i]))).toBeCloseTo(2500, 6);
    // without compensation the drawing changes on screen
    const plain = depthMoveWorld(surf, pivot, { world: cam.world, projection: 'perspective' }, 2500, false);
    const p2 = worldToCanvas(transformPoint(plain, pts[1]), vp, size)!;
    expect(Math.hypot(p2[0] - before[1][0], p2[1] - before[1][1])).toBeGreaterThan(1);
  });

  it('local transform round-trips a depth-moved world under a parent', () => {
    const parent = composeTransform(T([5, 5, 5], [0, 30, 0], [2, 2, 2]));
    const local = T([1, 2, 3], [10, 0, 0]);
    const world = m4mul(parent, composeTransform(local));
    const moved = depthMoveWorld(world, getTranslation(world), { world: cam.world, projection: 'perspective' }, 300, true);
    const back = localFromWorld(moved, parent, local);
    close(m4mul(parent, composeTransform(back)), moved, 1e-6);
  });

  it('re-parent keeps world positions', () => {
    const a = composeTransform(T([100, 0, 0], [0, 45, 0], [2, 1, 1]));
    const b = composeTransform(T([-50, 30, -200], [20, 0, 10], [1, 3, 1]));
    const pts = [1, 2, 3, 4, 5, 6, -7, 8, 9];
    const moved = transformPointArray(pts, reparentMatrix(a, b));
    for (let i = 0; i < 3; i++) {
      close(transformPoint(b, moved.slice(i * 3, i * 3 + 3)), transformPoint(a, pts.slice(i * 3, i * 3 + 3)), 1e-9);
    }
    expect(m4().length).toBe(16);
  });
});

describe('depth ordering', () => {
  const cam = { world: composeTransform(T([0, 0, 1000])), projection: 'perspective' as const };
  const mk = (id: string, z: number, layerIndex = 0, depthSort = 'depth') => ({ id, layer: { depthSort }, layerIndex, model: composeTransform(T([0, 0, z])) });
  it('sorts back to front in depth layers and keeps order elsewhere', async () => {
    const { orderStrokesForView } = await import('./depth');
    const list = [mk('near', 100), mk('far', -500), mk('mid', 0), mk('a', 300, 1, 'order'), mk('b', -300, 1, 'order')];
    const out = orderStrokesForView(list, cam, () => [0, 0, 0]).map((s) => s.id);
    expect(out).toEqual(['far', 'mid', 'near', 'a', 'b']);
  });
  it('strokes on one surface at one depth keep draw order (normal offset)', async () => {
    const { orderStrokesForView } = await import('./depth');
    const list = [mk('first', 0), mk('second', 0), mk('third', 0)];
    expect(orderStrokesForView(list, cam, () => [0, 0, 0]).map((s) => s.id)).toEqual(['first', 'second', 'third']);
  });
});
