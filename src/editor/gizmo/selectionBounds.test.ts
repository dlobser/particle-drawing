import { describe, expect, it } from 'vitest';
import { createDocument, identityTransform, newId, type Stroke, type Transform } from '../../core';
import { computeViewProjection, identityView, worldToCanvas, type CameraState } from '../../engine/camera';
import { evaluateScene } from '../../engine/evaluate';
import { composeTransform, transformPoint } from '../../engine/scene/xform';
import { Gizmo, type GizmoTarget } from './Gizmo';
import { boxCentre, selectionBox } from './selectionBounds';
import { SetTransformsCommand } from './setTransforms';

function line(surface: string, a: [number, number, number], b: [number, number, number], transform?: Transform): Stroke {
  const pts = [...a, ...a, ...a, ...b, ...b, ...b];
  return { id: newId('k'), kind: 'ink', surface, look: '', color: [0, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 2, points: pts }, channels: {}, ...(transform ? { transform } : {}) } as unknown as Stroke;
}

function docWith(strokes: Stroke[]) {
  const doc = createDocument();
  doc.strokes.push(...strokes);
  doc.layers[0].drawings[0].strokes.push(...strokes.map((s) => s.id));
  return doc;
}

describe('selection bounds (manipulator position)', () => {
  it('sits on the stroke, not at the surface origin', () => {
    const doc = createDocument();
    const home = doc.nodes.find((n) => n.type === 'surface')!.id;
    const s = line(home, [-100, 250, 0], [300, 350, 0]);
    const d2 = docWith([s]);
    d2.nodes = doc.nodes;
    const box = selectionBox(evaluateScene(d2, 0), [{ kind: 'stroke', obj: s }], d2.strokes)!;
    expect(boxCentre(box)).toEqual([100, 300, 0]);
  });

  it('follows the stroke transform and the surface (parent) matrix', () => {
    const doc = createDocument();
    const surf = doc.nodes.find((n) => n.type === 'surface')!;
    surf.transform = { ...identityTransform(), t: [0, 0, -500] };
    const s = line(surf.id, [0, 0, 0], [200, 0, 0], { ...identityTransform(), t: [10, 20, 0] });
    doc.strokes.push(s);
    doc.layers[0].drawings[0].strokes.push(s.id);
    const c = boxCentre(selectionBox(evaluateScene(doc, 0), [{ kind: 'stroke', obj: s }], doc.strokes)!);
    expect(c[0]).toBeCloseTo(110, 6);
    expect(c[1]).toBeCloseTo(20, 6);
    expect(c[2]).toBeCloseTo(-500, 6);
  });

  it('covers every selected stroke', () => {
    const doc = createDocument();
    const home = doc.nodes.find((n) => n.type === 'surface')!.id;
    const a = line(home, [0, 0, 0], [100, 0, 0]);
    const b = line(home, [300, 100, 0], [400, 200, 0]);
    doc.strokes.push(a, b);
    doc.layers[0].drawings[0].strokes.push(a.id, b.id);
    const c = boxCentre(selectionBox(evaluateScene(doc, 0), [{ kind: 'stroke', obj: a }, { kind: 'stroke', obj: b }], doc.strokes)!);
    expect(c).toEqual([200, 100, 0]);
  });
});

describe('manipulator with a custom origin', () => {
  const cam: CameraState = { projection: 'perspective', world: composeTransform({ t: [0, 0, 1000], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' }) as never, fovY: 0.8, orthoHeight: 1080, near: 1, far: 1e6 };
  const size = { frameW: 1920, frameH: 1080, canvasW: 1920, canvasH: 1080 };
  const view = { vp: computeViewProjection(cam, identityView(), size), size };

  it('draws at the origin and scales about it (stroke point stays fixed at the centre)', () => {
    let t = identityTransform();
    const origin: [number, number, number] = [100, 300, 0];
    const g = new Gizmo({
      getTarget: (): GizmoTarget => ({ transform: t, origin }),
      begin: () => {},
      update: (n) => (t = n),
      end: () => {},
      cancel: () => {},
    });
    g.mode = 'scale';
    const o = worldToCanvas(origin, view.vp, size)!;
    expect(g.pointerDown(o[0], o[1], view)).toBe(true); // uniform scale box at the origin
    g.pointerMove(o[0] + g.sizePx * Math.log(2), o[1], view);
    g.pointerUp();
    const m = composeTransform(t);
    const p = transformPoint(m, origin);
    expect(p[0]).toBeCloseTo(100, 6);
    expect(p[1]).toBeCloseTo(300, 6);
    expect(t.s[0]).toBeCloseTo(2, 6);
  });

  it('free move stays on the image-parallel plane (no depth drift off-centre)', () => {
    let t = identityTransform();
    const origin: [number, number, number] = [600, 300, 0];
    const g = new Gizmo({ getTarget: (): GizmoTarget => ({ transform: t, origin }), begin: () => {}, update: (n) => (t = n), end: () => {}, cancel: () => {} });
    g.mode = 'move';
    const o = worldToCanvas(origin, view.vp, size)!;
    expect(g.dragFree(o[0], o[1], view)).toBe(true);
    g.pointerMove(o[0] + 80, o[1] + 40, view);
    g.pointerUp();
    expect(t.t[2]).toBeCloseTo(0, 6);
    expect(t.t[0]).toBeGreaterThan(10);
  });
});

describe('SetTransformsCommand', () => {
  it('sets several transforms, merges per drag and undoes to the start', () => {
    const doc = createDocument();
    const home = doc.nodes.find((n) => n.type === 'surface')!.id;
    const a = line(home, [0, 0, 0], [1, 0, 0]);
    const b = line(home, [0, 0, 0], [1, 0, 0]);
    doc.strokes.push(a, b);
    const mk = (x: number) => new SetTransformsCommand([{ id: a.id, t: { ...identityTransform(), t: [x, 0, 0] } }, { id: b.id, t: { ...identityTransform(), t: [0, x, 0] } }]);
    const first = mk(5);
    first.do(doc);
    const second = mk(9);
    second.do(doc);
    expect(first.merge(second)).toBe(true);
    expect((doc.strokes[0].transform as Transform).t[0]).toBe(9);
    first.undo(doc);
    expect(doc.strokes[0].transform).toBeUndefined();
    expect(doc.strokes[1].transform).toBeUndefined();
  });
});
