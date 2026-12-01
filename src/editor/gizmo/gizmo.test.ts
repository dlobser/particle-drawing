import { describe, expect, it } from 'vitest';
import { identityTransform, type Transform } from '../../core/types';
import { computeViewProjection, identityView, worldToCanvas, type CameraState } from '../../engine/camera';
import { composeTransform, getTranslation, m4mul, transformPoint } from '../../engine/scene/xform';
import { Gizmo, type GizmoTarget } from './Gizmo';
import { axisParam, signedAngle } from './math';

const cam: CameraState = { projection: 'perspective', world: composeTransform({ t: [0, 0, 1000], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' }) as never, fovY: 0.8, orthoHeight: 1080, near: 1, far: 1e6 };
const size = { frameW: 1920, frameH: 1080, canvasW: 1920, canvasH: 1080 };
const view = { vp: computeViewProjection(cam, identityView(), size), size };

function rig(start: Transform, parentWorld?: number[]) {
  let t = structuredClone(start);
  const log: string[] = [];
  const g = new Gizmo({
    getTarget: (): GizmoTarget => ({ transform: t, parentWorld }),
    begin: (l) => log.push(`begin ${l}`),
    update: (n) => (t = n),
    end: () => log.push('end'),
    cancel: () => log.push('cancel'),
  });
  return { g, log, get t() { return t; } };
}

describe('gizmo maths', () => {
  it('axis parameter of a ray', () => {
    const s = axisParam({ origin: [5, 0, 10], dir: [0, 0, -1] }, [0, 0, 0], [1, 0, 0]);
    expect(s).toBeCloseTo(5, 9);
  });
  it('signed angle about an axis', () => {
    expect(signedAngle([1, 0, 0], [0, 1, 0], [0, 0, 1])).toBeCloseTo(Math.PI / 2, 9);
  });
});

describe('gizmo drags', () => {
  it('moves along X by the world distance under the pointer, one begin/end', () => {
    const r = rig(identityTransform());
    r.g.mode = 'move';
    r.g.space = 'world';
    const o = worldToCanvas([0, 0, 0], view.vp, size)!;
    // grab the X arrow halfway along
    const px = o[0] + r.g.sizePx * 0.5;
    expect(r.g.pointerDown(px, o[1], view)).toBe(true);
    const target = worldToCanvas([150, 0, 0], view.vp, size)!;
    r.g.pointerMove(target[0] + r.g.sizePx * 0.5 * (target[2] / o[2]), o[1], view);
    r.g.pointerUp();
    expect(r.t.t[0]).toBeGreaterThan(140);
    expect(r.t.t[1]).toBeCloseTo(0, 6);
    expect(r.log).toEqual(['begin Move', 'end']);
  });

  it('snaps moves to steps', () => {
    const r = rig(identityTransform());
    r.g.space = 'world';
    const o = worldToCanvas([0, 0, 0], view.vp, size)!;
    r.g.pointerDown(o[0] + 50, o[1], view);
    r.g.pointerMove(o[0] + 50 + 37, o[1], view, { snap: true });
    expect(r.t.t[0] % r.g.snap.move).toBeCloseTo(0, 6);
  });

  it('rotates about Z with the view ring keeping the position', () => {
    const r = rig({ t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' });
    r.g.mode = 'rotate';
    r.g.space = 'world';
    const o = worldToCanvas([0, 0, 0], view.vp, size)!;
    // Z ring faces the camera: grab it on the right, drag to the top
    const R = r.g.sizePx;
    expect(r.g.pointerDown(o[0] + R, o[1], view)).toBe(true);
    r.g.pointerMove(o[0], o[1] - R, view);
    r.g.pointerUp();
    expect(r.t.r[2]).toBeCloseTo(90, 1);
    expect(getTranslation(composeTransform(r.t))[0]).toBeCloseTo(0, 6);
  });

  it('pivot edit moves the pivot, not the object', () => {
    const r = rig({ t: [10, 0, 0], r: [0, 30, 0], s: [2, 2, 2], order: 'XYZ' });
    r.g.space = 'world';
    r.g.pivotEdit = true;
    const before = composeTransform(r.t);
    const o = worldToCanvas([10, 0, 0], view.vp, size)!;
    expect(r.g.pointerDown(o[0], o[1], view)).toBe(true); // free centre
    r.g.pointerMove(o[0] + 40, o[1] + 10, view);
    r.g.pointerUp();
    const after = composeTransform(r.t);
    for (let i = 0; i < 16; i++) expect(after[i]).toBeCloseTo(before[i], 6);
    expect((r.t as Transform & { pivot?: number[] }).pivot).toBeDefined();
  });

  it('works under a scaled, rotated parent (world delta respected)', () => {
    const parent = Array.from(composeTransform({ t: [100, 0, 0], r: [0, 0, 90], s: [2, 2, 2], order: 'XYZ' }));
    const r = rig(identityTransform(), parent);
    r.g.space = 'world';
    const origin = transformPoint(parent, [0, 0, 0]);
    const o = worldToCanvas(origin, view.vp, size)!;
    r.g.pointerDown(o[0], o[1], view);
    const to = worldToCanvas([origin[0] + 50, origin[1], 0], view.vp, size)!;
    r.g.pointerMove(to[0], to[1], view);
    const world = m4mul(parent, composeTransform(r.t));
    // free move slides on the camera-facing plane: the object lands under the pointer
    const on = worldToCanvas(getTranslation(world), view.vp, size)!;
    expect(on[0]).toBeCloseTo(to[0], 3);
    expect(on[1]).toBeCloseTo(to[1], 3);
  });
});
