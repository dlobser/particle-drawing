/**
 * Regression tests for "the dragged thing must go exactly where the pointer goes": every drag is
 * startTransform combined with (pointer-down -> current pointer), so many small moves and one big
 * move to the same pixel give the same transform, and the grabbed point stays under the pointer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocStore, createDocument, identityTransform, setProperty, type Transform } from '../../core';
import type { Vec3 } from '../../core/types';
import { canvasRay, computeViewProjection, identityView, worldToCanvas, type CameraState, type ViewTransform } from '../../engine/camera';
import { add, composeTransform, getTranslation, m4mul, sub, transformPoint, type M4 } from '../../engine/scene/xform';
import { coalesce, dropCoalesced, flushCoalesced } from './coalesce';
import { Gizmo, type AxisSpace, type GizmoMode, type GizmoTarget, type GizmoView } from './Gizmo';
import { axisParamScreen } from './math';
import { SetTransformsCommand } from './setTransforms';

const size = { frameW: 1920, frameH: 1080, canvasW: 1600, canvasH: 900 };

function makeView(camT: Vec3, camR: Vec3, v: ViewTransform = identityView()): GizmoView {
  const cam: CameraState = {
    projection: 'perspective',
    world: composeTransform({ t: camT, r: camR, s: [1, 1, 1], order: 'XYZ' }) as never,
    fovY: 0.8,
    orthoHeight: 1080,
    near: 1,
    far: 1e6,
  };
  return { vp: computeViewProjection(cam, v, size), size };
}

/** Straight-on camera, and an oblique one (the work view case: the drawing plane seen at an angle). */
const front = makeView([0, 0, 1500], [0, 0, 0]);
const oblique = makeView([900, 500, 1300], [-18, 32, 0]);
/** Zoomed, rotated, flipped 2D view. */
const twisted = makeView([0, 0, 1500], [0, 0, 0], { ...identityView(), zoom: 1.7, panX: 120, panY: -80, rotation: 0.6, flip: true } as ViewTransform);

const proj = (p: Vec3, v: GizmoView) => worldToCanvas(p, v.vp, v.size)!;

function rig(start: Transform, opts: { parentWorld?: number[]; origin?: Vec3; mode?: GizmoMode; space?: AxisSpace } = {}) {
  let t = structuredClone(start);
  let updates = 0;
  const g = new Gizmo({
    // the live transform: the gizmo must only read it at pointer-down
    getTarget: (): GizmoTarget => ({ transform: t, parentWorld: opts.parentWorld, origin: opts.origin }),
    begin: () => {},
    update: (n) => {
      t = n;
      updates++;
    },
    end: () => {},
    cancel: () => (t = structuredClone(start)),
  });
  g.mode = opts.mode ?? 'move';
  g.space = opts.space ?? 'world';
  return { g, get t() { return t; }, get updates() { return updates; } };
}

type Handle = { id: string; kind: string; pts: number[] };
const handlesOf = (g: Gizmo, v: GizmoView) => (g as unknown as { handles(v: GizmoView): Handle[] }).handles(v);

/** A pixel on the handle (75% along lines, centre of boxes / planes, first point of rings). */
function grabPixel(g: Gizmo, v: GizmoView, id: string, optional = false): [number, number] | null {
  const h = handlesOf(g, v).find((x) => x.id === id)!;
  expect(h, id).toBeTruthy();
  const c: [number, number][] = [];
  if (h.kind === 'line') c.push([h.pts[0] + 0.75 * (h.pts[2] - h.pts[0]), h.pts[1] + 0.75 * (h.pts[3] - h.pts[1])]);
  else if (h.kind === 'box') c.push([(h.pts[0] + h.pts[2]) / 2, (h.pts[1] + h.pts[3]) / 2]);
  else if (h.kind === 'poly') c.push([(h.pts[0] + h.pts[4]) / 2, (h.pts[1] + h.pts[5]) / 2]);
  else if (id === 'rfree') for (const f of [0.3, 0.15, 0.5]) c.push([h.pts[0] + h.pts[2] * f, h.pts[1] - h.pts[2] * f * 0.7]);
  else for (let i = 0; i + 1 < h.pts.length; i += 2) c.push([h.pts[i], h.pts[i + 1]]);
  const hit = c.find(([x, y]) => g.hitTest(x, y, v) === id) ?? null;
  if (!optional) expect(hit, `pixel on ${id}`).toBeTruthy();
  return hit;
}

function drag(r: ReturnType<typeof rig>, v: GizmoView, from: [number, number], dx: number, dy: number, steps: number, handle?: string, grab?: Vec3) {
  const ok = handle === 'direct' ? r.g.dragFree(from[0], from[1], v, {}, grab) : r.g.pointerDown(from[0], from[1], v);
  expect(ok).toBe(true);
  for (let i = 1; i <= steps; i++) r.g.pointerMove(from[0] + (dx * i) / steps, from[1] + (dy * i) / steps, v);
  r.g.pointerUp();
  return r.t;
}

function expectSameTransform(a: Transform, b: Transform, digits = 7) {
  const ma = composeTransform(a), mb = composeTransform(b);
  for (let i = 0; i < 16; i++) expect(ma[i]).toBeCloseTo(mb[i], digits);
}

const start: Transform = { t: [40, -30, 20], r: [10, -20, 15], s: [1.2, 0.9, 1.1], order: 'XYZ' };
const parent = Array.from(composeTransform({ t: [100, 50, -80], r: [0, 25, 30], s: [2, 1.5, 0.7], order: 'XYZ' }));

describe('gizmo drags: many small steps == one step', () => {
  const cases: [GizmoMode, string][] = [
    ['move', 'mfree'], ['move', 'mx'], ['move', 'my'], ['move', 'mxy'], ['move', 'myz'],
    ['rotate', 'rz'], ['rotate', 'rx'], ['rotate', 'rview'], ['rotate', 'rfree'],
    ['scale', 'sx'], ['scale', 'suni'],
  ];
  for (const [name, v] of [['front', front], ['oblique', oblique], ['twisted 2D view', twisted]] as const) {
    for (const space of ['world', 'object'] as AxisSpace[]) {
      for (const [mode, handle] of cases) {
        it(`${name} ${space} ${handle}`, () => {
          const a = rig(start, { parentWorld: parent, mode, space });
          const b = rig(start, { parentWorld: parent, mode, space });
          // plane handles seen edge-on cannot be grabbed (straight-on view)
          const from = grabPixel(a.g, v, handle, handle === 'myz' || handle === 'mxz' || handle === 'rfree');
          if (!from) return;
          const many = drag(a, v, from, 120, -46, 60);
          const one = drag(b, v, from, 120, -46, 1);
          expect(a.updates).toBe(60);
          expectSameTransform(many, one);
          // and it actually moved
          const moved = composeTransform(one), was = composeTransform(start);
          expect(Math.max(...Array.from(moved, (x, i) => Math.abs(x - was[i])))).toBeGreaterThan(1e-3);
        });
      }
    }
  }

  it('escape restores the start, an interrupted drag restarts from the new start', () => {
    const r = rig(start, { parentWorld: parent });
    const from = grabPixel(r.g, front, 'mfree')!;
    r.g.pointerDown(from[0], from[1], front);
    for (let i = 1; i <= 30; i++) r.g.pointerMove(from[0] + i * 2, from[1], front);
    r.g.cancel();
    expectSameTransform(r.t, start);
  });
});

describe('the grabbed point stays under the pointer', () => {
  for (const [name, v] of [['front', front], ['oblique', oblique], ['twisted 2D view', twisted]] as const) {
    it(`free move through a grabbed point away from the origin (${name})`, () => {
      // the manipulator sits at the selection centre; the user presses on the stroke elsewhere,
      // at another depth (the work view, a sphere, a multi-selection spread in depth)
      const origin: Vec3 = [0, 0, 0];
      const grab: Vec3 = [260, 120, -500];
      const r = rig(identityTransform(), { origin });
      const g0 = proj(grab, v);
      for (const steps of [1, 60]) {
        const r2 = rig(identityTransform(), { origin });
        const t = drag(r2, v, [g0[0], g0[1]], 137, -58, steps, 'direct', grab);
        const moved = transformPoint(composeTransform(t), grab);
        const c = proj(moved, v);
        expect(c[0]).toBeCloseTo(g0[0] + 137, 2);
        expect(c[1]).toBeCloseTo(g0[1] - 58, 2);
      }
      void r;
    });

    it(`axis handle tracks the pointer's foot on the projected axis (${name})`, () => {
      const origin: Vec3 = [60, -40, -150];
      for (const ax of ['mx', 'my', 'mz']) {
        const r = rig({ ...identityTransform(), t: origin });
        const h = handlesOf(r.g, v).find((x) => x.id === ax);
        if (!h || Math.hypot(h.pts[2] - h.pts[0], h.pts[3] - h.pts[1]) < 30) continue; // axis toward the camera
        const from = grabPixel(r.g, v, ax)!;
        const a = axisUnit(ax);
        // the world point grabbed on the axis: the one drawn under the press
        const s0 = axisParamScreen(from[0], from[1], origin, a, 100, (p) => proj(p, v), (x, y) => canvasRay(x, y, v.vp, v.size))!;
        const grabbed = add(origin, a.map((c) => c * s0) as Vec3);
        const g2 = proj(grabbed, v);
        expect(g2[0]).toBeCloseTo(from[0], 1);
        expect(g2[1]).toBeCloseTo(from[1], 1);
        for (const steps of [1, 45]) {
          const r2 = rig({ ...identityTransform(), t: origin });
          const t = drag(r2, v, from, 90, 70, steps);
          const shift = sub(t.t as Vec3, origin);
          const c = proj(add(grabbed, shift), v);
          // foot of the release pixel on the projected axis line
          const o = proj(origin, v), tip = [h.pts[2], h.pts[3]];
          const dx = tip[0] - o[0], dy = tip[1] - o[1];
          const u = ((from[0] + 90 - o[0]) * dx + (from[1] + 70 - o[1]) * dy) / (dx * dx + dy * dy);
          expect(c[0]).toBeCloseTo(o[0] + dx * u, 1);
          expect(c[1]).toBeCloseTo(o[1] + dy * u, 1);
        }
      }
    });
  }

  it('a view that changes during the drag (camera moved with the target) does not feed back', () => {
    const a = rig(start, { parentWorld: parent });
    const b = rig(start, { parentWorld: parent });
    const from = grabPixel(a.g, front, 'mfree')!;
    a.g.pointerDown(from[0], from[1], front);
    b.g.pointerDown(from[0], from[1], front);
    for (let i = 1; i <= 40; i++) {
      // a: the view handed in follows the moved object (as a camera constrained to it would)
      const moved = getTranslation(m4mul(parent as unknown as M4, composeTransform(a.t)));
      a.g.pointerMove(from[0] + i * 3, from[1] + i, makeView([moved[0], moved[1], 1500], [0, 0, 0]));
      b.g.pointerMove(from[0] + i * 3, from[1] + i, front);
    }
    a.g.pointerUp();
    b.g.pointerUp();
    expectSameTransform(a.t, b.t);
  });

  it('under a rotated, scaled parent the object follows the pointer exactly (many steps)', () => {
    const r = rig(identityTransform(), { parentWorld: parent });
    const origin = transformPoint(parent, [0, 0, 0]);
    const o = proj(origin, oblique);
    drag(r, oblique, [o[0], o[1]], -75, 133, 60);
    const at = proj(getTranslation(m4mul(parent as unknown as M4, composeTransform(r.t))), oblique);
    expect(at[0]).toBeCloseTo(o[0] - 75, 2);
    expect(at[1]).toBeCloseTo(o[1] + 133, 2);
  });
});

function axisUnit(ax: string): Vec3 {
  return ax === 'mx' ? [1, 0, 0] : ax === 'my' ? [0, 1, 0] : [0, 0, 1];
}

describe('coalescer', () => {
  let frames: (() => void)[] = [];
  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
  });
  afterEach(() => {
    dropCoalesced();
    // drain the scheduler so the next test starts idle
    for (let i = 0; i < 3; i++) {
      const f = frames;
      frames = [];
      f.forEach((cb) => cb());
    }
    vi.unstubAllGlobals();
  });
  const tick = () => {
    const f = frames;
    frames = [];
    f.forEach((cb) => cb());
  };

  it('applies the first move at once, keeps only the latest of a burst, never sums them', () => {
    const applied: number[] = [];
    let value = 0;
    // absolute updates (what the gizmo sends): the value is set, not added
    const move = (x: number) => () => {
      value = x;
      applied.push(x);
    };
    coalesce(move(2));
    coalesce(move(4));
    coalesce(move(6));
    expect(applied).toEqual([2]);
    tick();
    expect(applied).toEqual([2, 6]);
    coalesce(move(8));
    coalesce(move(10));
    flushCoalesced(); // pointer up
    expect(applied).toEqual([2, 6, 10]);
    expect(value).toBe(10);
    tick();
    expect(applied).toEqual([2, 6, 10]);
  });

  it('dropCoalesced (Escape) discards the waiting update', () => {
    const applied: number[] = [];
    coalesce(() => applied.push(1));
    coalesce(() => applied.push(2));
    dropCoalesced();
    tick();
    expect(applied).toEqual([1]);
  });
});

describe('gesture commands replace, never accumulate', () => {
  it('setProperty updates inside a gesture: last value wins, one undo step back to the start', () => {
    const doc = createDocument();
    const store = new DocStore(doc);
    const id = doc.nodes[1].id;
    const before = structuredClone(doc.nodes[1].transform);
    store.beginGesture('Move');
    for (let i = 1; i <= 50; i++) store.execute(setProperty(id, 'transform', { ...identityTransform(), t: [i * 2, 0, 0] }, 'Transform'));
    store.endGesture();
    expect(doc.nodes[1].transform.t).toEqual([100, 0, 0]);
    expect(store.history.entries.length).toBe(1);
    store.undo();
    expect(doc.nodes[1].transform).toEqual(before);
  });

  it('SetTransformsCommand merges by replacing the values; undo restores the start, cancel too', () => {
    const doc = createDocument();
    const store = new DocStore(doc);
    const ids = doc.nodes.map((n) => n.id);
    const before = ids.map((id) => structuredClone(doc.nodes.find((n) => n.id === id)!.transform));
    store.beginGesture('Move');
    for (let i = 1; i <= 30; i++) store.execute(new SetTransformsCommand(ids.map((id) => ({ id, t: { ...identityTransform(), t: [i, -i, 0] } }))));
    store.endGesture();
    for (const n of doc.nodes) expect(n.transform.t).toEqual([30, -30, 0]);
    expect(store.history.entries.length).toBe(1);
    store.undo();
    ids.forEach((id, k) => expect(doc.nodes.find((n) => n.id === id)!.transform).toEqual(before[k]));

    store.beginGesture('Move');
    for (let i = 1; i <= 10; i++) store.execute(new SetTransformsCommand(ids.map((id) => ({ id, t: { ...identityTransform(), t: [i, 0, 0] } }))));
    store.cancelGesture();
    ids.forEach((id, k) => expect(doc.nodes.find((n) => n.id === id)!.transform).toEqual(before[k]));
  });
});
