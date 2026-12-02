/**
 * Maya-style manipulator: one implementation for points, strokes, groups, surfaces, forces and
 * cameras. It knows nothing about what it moves: give it a target (a local transform plus its
 * parent's world matrix) and callbacks; it draws on a 2D overlay and turns pointer drags into new
 * transforms. See docs/ARCHITECTURE.md "Manipulator (gizmo)".
 *
 *   const gizmo = new Gizmo({
 *     getTarget: () => ({ transform, parentWorld }),        // null hides the gizmo
 *     begin: (label) => store.beginGesture(label),
 *     update: (t, delta) => store.execute(setProperty(id, 'transform', t)),
 *     end: () => store.endGesture(),
 *     cancel: () => store.cancelGesture(),
 *   });
 *   gizmo.mode = 'move';                                      // move | rotate | scale | universal
 *   overlay:  gizmo.draw(g, view)
 *   pointer:  if (gizmo.pointerDown(px, py, view, mods)) ...; gizmo.pointerMove(...); gizmo.pointerUp()
 *
 * Handles: axis arrows, plane handles, free centre; rotation rings + view ring + free trackball;
 * scale boxes + uniform centre. Axis spaces object/parent/world/view/surface. Pivot edit while
 * `pivotEdit` is true (hold D): move handles move the pivot without moving the object. Step
 * snapping while mods.snap (Ctrl): move `snap.move` units, rotate `snap.rotate` degrees, scale
 * `snap.scale`. Shift constrains free/plane moves to the dominant axis. Middle-drag anywhere drags
 * the last used axis. Each drag is one begin/update.../end bracket (one undo step).
 */
import type { Transform, Vec3 } from '../../core/types';
import { canvasRay, worldToCanvas, type FrameSize, type Ray, type ViewProjection } from '../../engine/camera';
import {
  add, axisOf, composeTransform, decomposeTRS, dot, fromTRS, getTranslation, m4, m4inv, m4mul, matrixToTransform, normalize, pivotOf, scale, setPivotKeepWorld,
  sub, transformDir, transformPoint, type M4,
} from '../../engine/scene/xform';
import { axisAngleMat, axisParamScreen, constrainToDominant, distSeg2, pointInPoly2, rayPlane, signedAngle, snapTo } from './math';

export type GizmoMode = 'move' | 'rotate' | 'scale' | 'universal';
export type AxisSpace = 'object' | 'parent' | 'world' | 'view' | 'surface';
export const AXIS_SPACES: AxisSpace[] = ['object', 'parent', 'world', 'view', 'surface'];

export interface GizmoTarget {
  /** Current local transform of the thing being moved. */
  transform: Transform;
  /** World matrix of its parent (identity / omitted for roots). */
  parentWorld?: ArrayLike<number>;
  /** World matrix whose axes define the "surface" axis space (e.g. the stroke's surface). */
  surfaceWorld?: ArrayLike<number>;
  /** Hide handles that make no sense for the target (e.g. rotate for a point). */
  allow?: { move?: boolean; rotate?: boolean; scale?: boolean };
  /**
   * World-space point where the manipulator sits and rotates/scales about, when it is not the
   * transform's own pivot (e.g. the selection's bounding-box centre for a stroke whose points sit
   * away from its origin). Omitted: transform.t + pivot in parent space.
   */
  origin?: Vec3;
}

export interface GizmoCallbacks {
  getTarget(): GizmoTarget | null;
  /** A drag starts (open an undo gesture). */
  begin(label: string): void;
  /** New local transform, plus the world-space delta matrix (newWorld x inverse(startWorld)). */
  update(t: Transform, worldDelta: M4): void;
  end(): void;
  cancel(): void;
}

export interface GizmoView {
  vp: ViewProjection;
  size: FrameSize;
}

export interface GizmoMods {
  shift?: boolean;
  /** Step snapping (Ctrl). */
  snap?: boolean;
  /** Middle button: drag the active axis without hitting a handle. */
  middle?: boolean;
}

type HandleId =
  | 'mx' | 'my' | 'mz' | 'mxy' | 'myz' | 'mxz' | 'mfree'
  | 'rx' | 'ry' | 'rz' | 'rview' | 'rfree'
  | 'sx' | 'sy' | 'sz' | 'suni';

interface Handle2D {
  id: HandleId;
  kind: 'line' | 'poly' | 'ring' | 'box';
  pts: number[];
  color: string;
  /** For rings: which points are on the far side (drawn faded). */
  back?: boolean[];
}

const AXIS_COLORS = ['#e8473f', '#5fcf3a', '#3f7ff0'];
const HOVER = '#ffd400';

interface Drag {
  handle: HandleId;
  startTransform: Transform;
  startWorld: M4;
  parentWorld: M4;
  origin: Vec3;
  axes: [Vec3, Vec3, Vec3];
  startRay: Ray;
  startPx: [number, number];
  /**
   * The view at pointer-down. Every move is computed in it (pointer-down -> current pointer), so
   * the drag cannot feed back through a view that changes with what is being moved (a camera, or
   * a camera constrained to the target).
   */
  view: GizmoView;
  /** World point the move plane goes through: the grabbed point (direct drag) or the origin. */
  planePoint: Vec3;
  /** Axis length in world units at pointer-down (screen-space axis tracking). */
  span: number;
  startHit: Vec3 | null;
  startParam: number | null;
  pivot: boolean;
  /** The origin came from GizmoTarget.origin (not the transform's pivot). */
  customOrigin: boolean;
  lastUpdate?: Transform;
}

export class Gizmo {
  mode: GizmoMode = 'move';
  space: AxisSpace = 'object';
  /** Handle length in canvas px. */
  sizePx = 110;
  pivotEdit = false;
  snap = { move: 10, rotate: 15, scale: 0.1 };
  private hover: HandleId | null = null;
  private drag: Drag | null = null;
  private lastAxis: HandleId = 'mx';

  constructor(private cb: GizmoCallbacks) {}

  get dragging() {
    return this.drag !== null;
  }

  /** World matrix of the target and its parent. */
  private frames(t: GizmoTarget) {
    const parentWorld = t.parentWorld ? (Array.from(t.parentWorld) as unknown as M4) : m4();
    const world = m4mul(parentWorld, composeTransform(t.transform));
    if (t.origin) return { parentWorld, world, origin: [t.origin[0], t.origin[1], t.origin[2]] as Vec3 };
    const p = pivotOf(t.transform);
    const local = add(t.transform.t, p);
    const origin = transformPoint(parentWorld, local);
    return { parentWorld, world, origin };
  }

  axesFor(t: GizmoTarget, view: GizmoView, world: M4, parentWorld: M4): [Vec3, Vec3, Vec3] {
    let m: ArrayLike<number> | null = null;
    switch (this.space) {
      case 'object':
        m = world;
        break;
      case 'parent':
        m = parentWorld;
        break;
      case 'surface':
        m = t.surfaceWorld ?? null;
        break;
      case 'view':
        m = view.vp.camera.world;
        break;
      default:
        m = null;
    }
    if (!m) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const x = axisOf(m, 0), y = axisOf(m, 1);
    // re-orthonormalise (parents may shear)
    const z = normalize(cross3(x, y));
    const y2 = normalize(cross3(z, x));
    return [x, y2, z];
  }

  /** World units per canvas px at a point (for constant on-screen handle size). */
  private unitsPerPx(origin: Vec3, view: GizmoView): number {
    const c = worldToCanvas(origin, view.vp, view.size);
    const w = c ? c[2] : 1;
    return w / Math.max(1e-9, view.vp.pxScale);
  }

  private handles(view: GizmoView): Handle2D[] {
    const t = this.cb.getTarget();
    if (!t) return [];
    const { world, parentWorld, origin } = this.frames(t);
    const axes = this.axesFor(t, view, world, parentWorld);
    const L = this.sizePx * this.unitsPerPx(origin, view);
    const P = (p: Vec3) => worldToCanvas(p, view.vp, view.size);
    const o2 = P(origin);
    if (!o2) return [];
    const out: Handle2D[] = [];
    const allow = t.allow ?? {};
    const showMove = (this.mode === 'move' || this.mode === 'universal' || this.pivotEdit) && allow.move !== false;
    const showRot = (this.mode === 'rotate' || this.mode === 'universal') && !this.pivotEdit && allow.rotate !== false;
    const showScale = (this.mode === 'scale' || this.mode === 'universal') && !this.pivotEdit && allow.scale !== false;
    const camPos = getTranslation(view.vp.camera.world);
    const toCam = view.vp.camera.projection === 'orthographic' ? axisOf(view.vp.camera.world, 2) : normalize(sub(camPos, origin));
    const ids: ['mx', 'my', 'mz'] = ['mx', 'my', 'mz'];
    const sids: ['sx', 'sy', 'sz'] = ['sx', 'sy', 'sz'];

    if (showMove) {
      for (let k = 0; k < 3; k++) {
        const tip = P(add(origin, scale(axes[k], L)));
        if (tip) out.push({ id: ids[k], kind: 'line', pts: [o2[0], o2[1], tip[0], tip[1]], color: AXIS_COLORS[k] });
      }
      // plane handles: small squares between two axes (third axis = normal)
      const planes: [HandleId, number, number][] = [['mxy', 0, 1], ['myz', 1, 2], ['mxz', 0, 2]];
      for (const [id, a, b] of planes) {
        const q = [0.22, 0.38].map((f) => f * L);
        const corners = [[q[0], q[0]], [q[1], q[0]], [q[1], q[1]], [q[0], q[1]]].map(([u, v]) => P(add(origin, add(scale(axes[a], u), scale(axes[b], v)))));
        if (corners.every(Boolean)) out.push({ id, kind: 'poly', pts: corners.flatMap((c) => [c![0], c![1]]), color: AXIS_COLORS[3 - a - b] });
      }
      const r = 7;
      out.push({ id: 'mfree', kind: 'box', pts: [o2[0] - r, o2[1] - r, o2[0] + r, o2[1] + r], color: this.pivotEdit ? '#ff9f1a' : '#e0e0e0' });
    }
    if (showScale) {
      const f = this.mode === 'universal' ? 0.7 : 1;
      for (let k = 0; k < 3; k++) {
        const tip = P(add(origin, scale(axes[k], L * f)));
        if (!tip) continue;
        if (this.mode === 'scale') out.push({ id: sids[k], kind: 'line', pts: [o2[0], o2[1], tip[0], tip[1]], color: AXIS_COLORS[k] });
        const r = 5;
        out.push({ id: sids[k], kind: 'box', pts: [tip[0] - r, tip[1] - r, tip[0] + r, tip[1] + r], color: AXIS_COLORS[k] });
      }
      if (this.mode === 'scale') {
        const r = 8;
        out.push({ id: 'suni', kind: 'box', pts: [o2[0] - r, o2[1] - r, o2[0] + r, o2[1] + r], color: '#e0e0e0' });
      }
    }
    if (showRot) {
      const rr = this.mode === 'universal' ? L * 1.15 : L;
      const rids: ['rx', 'ry', 'rz'] = ['rx', 'ry', 'rz'];
      for (let k = 0; k < 3; k++) {
        const u = axes[(k + 1) % 3], v = axes[(k + 2) % 3];
        const pts: number[] = [];
        const back: boolean[] = [];
        for (let i = 0; i <= 64; i++) {
          const a = (i / 64) * Math.PI * 2;
          const dir = add(scale(u, Math.cos(a)), scale(v, Math.sin(a)));
          const p = P(add(origin, scale(dir, rr)));
          if (!p) continue;
          pts.push(p[0], p[1]);
          back.push(dot(dir, toCam) < -0.02);
        }
        out.push({ id: rids[k], kind: 'ring', pts, color: AXIS_COLORS[k], back });
      }
      // view ring (screen circle) and free trackball (inside)
      const R = (rr / this.unitsPerPx(origin, view)) * 1.2;
      const vpts: number[] = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        vpts.push(o2[0] + Math.cos(a) * R, o2[1] + Math.sin(a) * R);
      }
      out.push({ id: 'rview', kind: 'ring', pts: vpts, color: '#7fd0ff' });
      out.push({ id: 'rfree', kind: 'ring', pts: [o2[0], o2[1], (rr / this.unitsPerPx(origin, view)) * 0.95], color: 'rgba(200,200,200,0.12)' });
    }
    return out;
  }

  hitTest(px: number, py: number, view: GizmoView): HandleId | null {
    const hs = this.handles(view);
    const tol = 8 * (globalThis.devicePixelRatio || 1);
    // boxes and centre first, then lines, planes, rings, trackball last
    const order: Handle2D['kind'][] = ['box', 'line', 'poly', 'ring'];
    for (const kind of order) {
      for (let i = hs.length - 1; i >= 0; i--) {
        const h = hs[i];
        if (h.kind !== kind) continue;
        if (h.id === 'rfree') continue;
        if (kind === 'box') {
          if (px >= h.pts[0] - 3 && px <= h.pts[2] + 3 && py >= h.pts[1] - 3 && py <= h.pts[3] + 3) return h.id;
        } else if (kind === 'line') {
          if (distSeg2(px, py, h.pts[0], h.pts[1], h.pts[2], h.pts[3]) < tol) return h.id;
        } else if (kind === 'poly') {
          if (pointInPoly2(px, py, h.pts)) return h.id;
        } else {
          for (let k = 0; k + 3 < h.pts.length; k += 2) {
            if (h.back && h.back[k / 2] && h.id !== 'rview') continue;
            if (distSeg2(px, py, h.pts[k], h.pts[k + 1], h.pts[k + 2], h.pts[k + 3]) < tol) return h.id;
          }
        }
      }
    }
    const free = hs.find((h) => h.id === 'rfree');
    if (free && Math.hypot(px - free.pts[0], py - free.pts[1]) < free.pts[2]) return 'rfree';
    return null;
  }

  /** Update hover state; returns true when it changed (redraw). */
  hoverAt(px: number, py: number, view: GizmoView): boolean {
    if (this.drag) return false;
    const h = this.hitTest(px, py, view);
    const changed = h !== this.hover;
    this.hover = h;
    return changed;
  }

  /**
   * Start a free move from any pixel, e.g. when the user drags a selected stroke itself instead of
   * a handle. `grab` is the world point under the pointer (on the stroke): the move slides on the
   * camera-facing plane through it, so that point stays exactly under the pointer. Omitted: the
   * plane goes through the manipulator. Same callbacks as a handle drag.
   */
  dragFree(px: number, py: number, view: GizmoView, mods: GizmoMods = {}, grab?: Vec3 | null): boolean {
    return this.pointerDown(px, py, view, mods, 'mfree', grab ?? undefined);
  }

  pointerDown(px: number, py: number, view: GizmoView, mods: GizmoMods = {}, force?: HandleId, grab?: Vec3): boolean {
    const t = this.cb.getTarget();
    if (!t) return false;
    let handle = force ?? this.hitTest(px, py, view);
    if (!handle && mods.middle) handle = this.lastAxis;
    if (!handle) return false;
    const { world, parentWorld, origin } = this.frames(t);
    const axes = this.axesFor(t, view, world, parentWorld);
    const ray = canvasRay(px, py, view.vp, view.size);
    const pivot = this.pivotEdit && handle.startsWith('m');
    this.drag = {
      handle,
      startTransform: structuredClone(t.transform),
      startWorld: world,
      parentWorld,
      origin,
      axes,
      startRay: ray,
      startPx: [px, py],
      view: { vp: view.vp, size: { ...view.size } },
      planePoint: handle === 'mfree' && grab && !pivot ? [grab[0], grab[1], grab[2]] : origin,
      span: this.sizePx * this.unitsPerPx(origin, view),
      startHit: null,
      startParam: null,
      pivot,
      customOrigin: !!t.origin,
    };
    const d = this.drag;
    const ax = axisIndex(handle);
    if (handle === 'mx' || handle === 'my' || handle === 'mz') d.startParam = this.axisAt(px, py, d, axes[ax]);
    else if (handle.startsWith('m')) d.startHit = rayPlane(ray, d.planePoint, this.planeNormal(handle, axes, view, origin));
    else if (handle === 'rx' || handle === 'ry' || handle === 'rz' || handle === 'rview') d.startHit = rayPlane(ray, origin, this.rotAxis(handle, axes, view, origin));
    if (handle !== 'mfree' && handle !== 'rfree' && handle !== 'suni' && handle !== 'rview') this.lastAxis = handle;
    this.hover = handle;
    const label = pivot ? 'Move pivot' : handle.startsWith('m') ? 'Move' : handle.startsWith('r') ? 'Rotate' : 'Scale';
    this.cb.begin(label);
    return true;
  }

  /** Axis parameter under the pointer, tracked in screen space (see math.ts axisParamScreen). */
  private axisAt(px: number, py: number, d: Drag, axis: Vec3): number | null {
    const v = d.view;
    return axisParamScreen(px, py, d.origin, axis, d.span, (p) => worldToCanvas(p, v.vp, v.size), (x, y) => canvasRay(x, y, v.vp, v.size));
  }

  private planeNormal(h: HandleId, axes: [Vec3, Vec3, Vec3], view: GizmoView, origin: Vec3): Vec3 {
    if (h === 'mxy') return axes[2];
    if (h === 'myz') return axes[0];
    if (h === 'mxz') return axes[1];
    // free move: the plane parallel to the image plane (camera forward), so a stroke drawn facing
    // the camera stays at its depth wherever it is on screen
    void origin;
    return axisOf(view.vp.camera.world, 2);
  }

  private rotAxis(h: HandleId, axes: [Vec3, Vec3, Vec3], view: GizmoView, origin: Vec3): Vec3 {
    if (h === 'rx') return axes[0];
    if (h === 'ry') return axes[1];
    if (h === 'rz') return axes[2];
    return this.viewDir(view, origin);
  }

  /** Unit vector from the target toward the camera. */
  private viewDir(view: GizmoView, origin: Vec3): Vec3 {
    const cw = view.vp.camera.world;
    if (view.vp.camera.projection === 'orthographic') return axisOf(cw, 2);
    return normalize(sub(getTranslation(cw), origin));
  }

  /**
   * Pointer moved during a drag. The result is always startTransform combined with the change from
   * the pointer-down pixel to (px, py), both read in the view captured at pointer-down (`_view` is
   * accepted for compatibility and ignored), never from the live transform: calling this once or
   * many times along the way to the same pixel gives the same transform.
   */
  pointerMove(px: number, py: number, _view?: GizmoView, mods: GizmoMods = {}): void {
    const d = this.drag;
    if (!d) return;
    const view = d.view;
    const ray = canvasRay(px, py, view.vp, view.size);
    const h = d.handle;
    let delta: M4 | null = null; // world-space delta applied to the start world
    let newT: Transform | null = null;

    if (h.startsWith('m')) {
      let move: Vec3 | null = null;
      if (h === 'mx' || h === 'my' || h === 'mz') {
        const ax = d.axes[axisIndex(h)];
        const s = this.axisAt(px, py, d, ax);
        if (s !== null && d.startParam !== null) {
          let ds = s - d.startParam;
          if (mods.snap) ds = snapTo(ds, this.snap.move);
          move = scale(normalize(ax), ds);
        }
      } else {
        const hit = rayPlane(ray, d.planePoint, this.planeNormal(h, d.axes, view, d.origin));
        if (hit && d.startHit) {
          move = sub(hit, d.startHit);
          if (mods.shift) move = constrainToDominant(move, d.axes);
          if (mods.snap) move = d.axes.reduce<Vec3>((acc, a) => add(acc, scale(a, snapTo(dot(move!, a), this.snap.move))), [0, 0, 0]);
        }
      }
      if (!move) return;
      if (d.pivot) {
        // move the pivot only: new pivot in the object's local space, object stays put
        const localM = composeTransform(d.startTransform);
        const pw = add(d.origin, move);
        const inParent = transformPoint(m4inv(d.parentWorld), pw);
        const pLocal = transformPoint(m4inv(localM), inParent);
        newT = setPivotKeepWorld(d.startTransform, pLocal);
        delta = m4();
      } else {
        delta = m4();
        delta[12] = move[0];
        delta[13] = move[1];
        delta[14] = move[2];
      }
    } else if (h.startsWith('r')) {
      let axis: Vec3, angle = 0;
      if (h === 'rfree') {
        // trackball: screen drag rotates about camera up (dx) and camera right (dy)
        const cw = view.vp.camera.world;
        const right = axisOf(cw, 0), up = axisOf(cw, 1);
        const dx = px - d.startPx[0], dy = py - d.startPx[1];
        const k = Math.PI / (this.sizePx * 2);
        const v = add(scale(up, dx), scale(right, dy));
        const l = Math.hypot(...v);
        if (l < 1e-9) return;
        axis = scale(v, 1 / l);
        angle = Math.hypot(dx, dy) * k;
      } else {
        axis = this.rotAxis(h, d.axes, view, d.origin);
        const hit = rayPlane(ray, d.origin, axis);
        if (hit && d.startHit) angle = signedAngle(sub(d.startHit, d.origin), sub(hit, d.origin), axis);
        else {
          // plane edge-on: fall back to horizontal screen drag
          angle = ((px - d.startPx[0]) / this.sizePx) * Math.PI * 0.5;
        }
        if (mods.snap) angle = (snapTo((angle * 180) / Math.PI, this.snap.rotate) * Math.PI) / 180;
      }
      const R = fromTRS([0, 0, 0], axisAngleMat(axis, angle), [1, 1, 1]);
      // T(origin) R T(-origin)
      const a = m4(), b = m4();
      a[12] = d.origin[0];
      a[13] = d.origin[1];
      a[14] = d.origin[2];
      b[12] = -d.origin[0];
      b[13] = -d.origin[1];
      b[14] = -d.origin[2];
      delta = m4mul(m4mul(a, R), b);
    } else {
      // scale: factor from screen drag along the projected axis (uniform: horizontal drag)
      const o2 = worldToCanvas(d.origin, view.vp, view.size);
      if (!o2) return;
      let f = 1;
      const s = new Array(3).fill(1) as Vec3;
      if (h === 'suni') {
        f = Math.exp((px - d.startPx[0]) / this.sizePx);
        if (mods.snap) f = Math.max(this.snap.scale, snapTo(f, this.snap.scale));
        s[0] = s[1] = s[2] = f;
      } else {
        const k = axisIndex(h);
        const tip = worldToCanvas(add(d.origin, scale(d.axes[k], this.sizePx * this.unitsPerPx(d.origin, view))), view.vp, view.size);
        if (!tip) return;
        const ax = [tip[0] - o2[0], tip[1] - o2[1]];
        const l2 = ax[0] * ax[0] + ax[1] * ax[1] || 1;
        const along = ((px - d.startPx[0]) * ax[0] + (py - d.startPx[1]) * ax[1]) / l2;
        f = 1 + along;
        if (mods.snap) f = snapTo(f, this.snap.scale);
        s[k] = f;
      }
      // Scale in object space directly on transform.s (clean, no shear) when axes are the object's
      if ((this.space === 'object' || h === 'suni') && !d.customOrigin) {
        newT = structuredClone(d.startTransform);
        newT.s = [d.startTransform.s[0] * s[0], d.startTransform.s[1] * s[1], d.startTransform.s[2] * s[2]];
        const startLocal = composeTransform(d.startTransform);
        const newLocal = composeTransform(newT);
        delta = m4mul(m4mul(d.parentWorld, m4mul(newLocal, m4inv(startLocal))), m4inv(d.parentWorld));
      } else {
        // scale along world-ish axes about the origin: B S B^-1
        const B = fromTRS([0, 0, 0], [[d.axes[0][0], d.axes[1][0], d.axes[2][0]], [d.axes[0][1], d.axes[1][1], d.axes[2][1]], [d.axes[0][2], d.axes[1][2], d.axes[2][2]]], [1, 1, 1]);
        const S = fromTRS([0, 0, 0], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], s);
        const a = m4(), b = m4();
        a[12] = d.origin[0];
        a[13] = d.origin[1];
        a[14] = d.origin[2];
        b[12] = -d.origin[0];
        b[13] = -d.origin[1];
        b[14] = -d.origin[2];
        delta = m4mul(m4mul(m4mul(a, B), m4mul(S, m4inv(B))), b);
      }
    }
    if (!delta) return;
    if (!newT) {
      const newWorld = m4mul(delta, d.startWorld);
      const local = m4mul(m4inv(d.parentWorld), newWorld);
      newT = matrixToTransform(local, d.startTransform);
    }
    d.lastUpdate = newT;
    this.cb.update(newT, delta);
  }

  pointerUp(): void {
    if (!this.drag) return;
    this.drag = null;
    this.cb.end();
  }

  cancel(): void {
    if (!this.drag) return;
    this.drag = null;
    this.cb.cancel();
  }

  draw(g: CanvasRenderingContext2D, view: GizmoView): void {
    const hs = this.handles(view);
    if (!hs.length) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const active = this.drag?.handle ?? this.hover;
    g.save();
    g.lineCap = 'round';
    for (const h of hs) {
      const hot = h.id === active;
      const col = hot ? HOVER : h.color;
      g.lineWidth = (hot ? 3 : 2) * dpr;
      g.strokeStyle = col;
      g.fillStyle = col;
      if (h.kind === 'line') {
        g.beginPath();
        g.moveTo(h.pts[0], h.pts[1]);
        g.lineTo(h.pts[2], h.pts[3]);
        g.stroke();
        if (h.id.startsWith('m')) arrowHead(g, h.pts, 10 * dpr);
      } else if (h.kind === 'poly') {
        g.globalAlpha = hot ? 0.8 : 0.45;
        g.beginPath();
        for (let i = 0; i < h.pts.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, h.pts[i], h.pts[i + 1]);
        g.closePath();
        g.fill();
        g.globalAlpha = 1;
      } else if (h.kind === 'box') {
        g.fillRect(h.pts[0], h.pts[1], h.pts[2] - h.pts[0], h.pts[3] - h.pts[1]);
      } else if (h.id === 'rfree') {
        g.fillStyle = hot ? 'rgba(255,212,0,0.12)' : h.color;
        g.beginPath();
        g.arc(h.pts[0], h.pts[1], h.pts[2], 0, Math.PI * 2);
        g.fill();
      } else {
        for (let i = 0; i + 3 < h.pts.length; i += 2) {
          const back = h.back?.[i / 2];
          g.globalAlpha = back ? 0.2 : 1;
          g.beginPath();
          g.moveTo(h.pts[i], h.pts[i + 1]);
          g.lineTo(h.pts[i + 2], h.pts[i + 3]);
          g.stroke();
        }
        g.globalAlpha = 1;
      }
    }
    if (this.drag && this.drag.handle.startsWith('r') && this.drag.lastUpdate) {
      const e = this.drag.lastUpdate.r;
      g.fillStyle = '#fff';
      g.font = `${12 * dpr}px sans-serif`;
      const o = worldToCanvas(this.drag.origin, view.vp, view.size);
      if (o) g.fillText(`${e.map((v) => v.toFixed(1)).join('  ')}°`, o[0] + 14 * dpr, o[1] - 14 * dpr);
    }
    g.restore();
  }
}

function axisIndex(h: HandleId): number {
  const c = h[1];
  return c === 'x' ? 0 : c === 'y' ? 1 : c === 'z' ? 2 : 0;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function arrowHead(g: CanvasRenderingContext2D, pts: number[], size: number) {
  const [ax, ay, bx, by] = pts;
  const a = Math.atan2(by - ay, bx - ax);
  g.beginPath();
  g.moveTo(bx + Math.cos(a) * size, by + Math.sin(a) * size);
  g.lineTo(bx + Math.cos(a + 2.5) * size * 0.6, by + Math.sin(a + 2.5) * size * 0.6);
  g.lineTo(bx + Math.cos(a - 2.5) * size * 0.6, by + Math.sin(a - 2.5) * size * 0.6);
  g.closePath();
  g.fill();
}

// re-exported for adapters
export { decomposeTRS, transformDir };
