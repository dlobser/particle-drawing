/**
 * Per-pane camera logic shared by the render pane (shell/Viewport.tsx) and the work pane
 * (viewport3d/WorkPane.tsx): which camera a pane shows, ray -> active surface hits, Alt navigation
 * (Maya: Alt+LMB orbit, Alt+MMB pan, Alt+RMB / wheel dolly), framing, and the follow-view page.
 *
 * Render pane: while the render camera is locked, navigation moves only the 2D view transform
 * (Alt+LMB rotates the view, Alt+MMB pans it, Alt+RMB zooms it). Unlocked, the same gestures move
 * the camera node through commands (one drag = one undo step).
 */
import { setProperty, type CameraNode, type Id, type SceneNode, type Vec3 } from '../../core';
import {
  canvasRay, FIT_MARGIN, identityView, projectionMatrix, rotateViewAt, worldToCanvas, zoomViewAt, type CameraState, type FrameSize, type ViewTransform,
} from '../../engine/camera';
import type { EvaluatedScene } from '../../engine/evaluate';
import { frameView, sceneCamera, type FrameView } from '../../engine/frameCamera';
import { boundsSphere, frameDistance, orbitCameraState, type OrbitCamera } from '../../engine/scene/cameras';
import { depthOf, localFromWorld } from '../../engine/scene/depth';
import { axisAngleMat } from '../gizmo/math';
import { intersectSurface, shapeFor, type SurfaceParams } from '../../engine/scene/surfaces';
import { add, axisOf, fromTRS, getTranslation, len, m4, m4mul, normalize, scale, sub, transformDir, transformPoint, type M4 } from '../../engine/scene/xform';
import { useEditor } from '../state/editorStore';
import { activeSurfaceId, docStore, requestRender } from '../state/session';
import { currentScene } from './sceneCache';
import { useView3d, type PaneId } from './view3dStore';

/** Work pane 2D view: zoom so the project-frame-aspect picture covers the whole canvas. */
export function workView(canvasW: number, canvasH: number, frameW: number, frameH: number): ViewTransform {
  const fit = Math.min(canvasW / frameW, canvasH / frameH);
  const cover = Math.max(canvasW / frameW, canvasH / frameH);
  return { ...identityView(), zoom: cover / fit / FIT_MARGIN };
}

export function workCamera(): CameraState {
  return orbitCameraState(useView3d.getState().work);
}

export function paneFrameView(pane: PaneId, scene: EvaluatedScene, w: number, h: number): FrameView {
  if (pane === 'work') {
    return frameView(scene, w, h, workView(w, h, scene.settings.width, scene.settings.height), workCamera());
  }
  return frameView(scene, w, h, useEditor.getState().view);
}

/** Ray-cast a canvas pixel onto the active surface (silhouette fallback when it misses). */
export function hitActiveSurface(fv: FrameView, scene: EvaluatedScene, px: number, py: number) {
  const surfaceId = activeSurfaceId();
  if (!surfaceId) return null;
  const node = scene.nodes.get(surfaceId);
  const world = (scene.worldMatrices.get(surfaceId) as M4 | undefined) ?? m4();
  const hit = intersectSurface((node as unknown as SurfaceParams) ?? { shape: 'plane' }, world, canvasRay(px, py, fv.vp, fv.size));
  if (!hit) return null;
  return { local: hit.point, surfaceId, normal: hit.normal, world: hit.world };
}

/**
 * Factor from brush width (frame px in screen mode, world units in world mode) to stored width in
 * the surface's local units at a hit. Screen mode keeps the on-screen width wherever the page is.
 */
export function widthScaleAt(fv: FrameView, scene: EvaluatedScene, surfaceId: Id, local: Vec3, worldPt: Vec3): number {
  const world = (scene.worldMatrices.get(surfaceId) as M4 | undefined) ?? m4();
  const node = scene.nodes.get(surfaceId) as unknown as SurfaceParams | undefined;
  const fr = shapeFor(node ?? { shape: 'plane' }).frame(local);
  const localScale = (len(transformDir(world, fr.tangentU)) + len(transformDir(world, fr.tangentV))) / 2 || 1;
  if (useView3d.getState().widthMode === 'world') return 1 / localScale;
  const cam = fv.vp.camera;
  const p5 = projectionMatrix(cam, fv.size.frameW, fv.size.frameH)[5];
  const c = worldToCanvas(worldPt, fv.vp, fv.size);
  const w = cam.projection === 'orthographic' ? 1 : (c?.[2] ?? 1);
  const unitsPerFramePx = w / (p5 * (fv.size.frameH / 2));
  return unitsPerFramePx / localScale;
}

// ---------------------------------------------------------------- navigation

interface NavState {
  pane: PaneId;
  kind: 'orbit' | 'pan' | 'dolly';
  x: number;
  y: number;
  /** For render camera moves inside one gesture. */
  camGesture: boolean;
}
let nav: NavState | null = null;

/** Render camera node shown in the render pane at the current frame. */
export function renderCameraNode(scene: EvaluatedScene): CameraNode | undefined {
  return scene.camera?.node;
}

export function renderCamLocked(): boolean {
  return !useView3d.getState().renderCamUnlocked;
}

function size(fv: FrameView): FrameSize {
  return fv.size;
}

/** Start Alt navigation (or plain middle-drag in the work pane). Returns true when consumed. */
export function navDown(pane: PaneId, e: PointerEvent, px: number, py: number): boolean {
  const workPlain = pane === 'work' && e.button === 1 && !e.altKey;
  if (!e.altKey && !workPlain) return false;
  const kind: NavState['kind'] = e.button === 0 ? 'orbit' : e.button === 1 ? 'pan' : 'dolly';
  const camGesture = pane === 'render' && !renderCamLocked() && !!currentScene().camera;
  if (camGesture) docStore.beginGesture(kind === 'orbit' ? 'Tumble camera' : kind === 'pan' ? 'Track camera' : 'Dolly camera');
  nav = { pane, kind, x: px, y: py, camGesture };
  return true;
}

export function navActive(): boolean {
  return nav !== null;
}

export function navMove(px: number, py: number, fv: FrameView): void {
  const n = nav;
  if (!n) return;
  const dx = px - n.x, dy = py - n.y;
  n.x = px;
  n.y = py;
  if (n.pane === 'work') {
    useView3d.setState((s) => ({ work: moveOrbit(s.work, n.kind, dx, dy, fv) }));
  } else if (n.camGesture) {
    moveRenderCamera(n.kind, dx, dy, fv);
  } else {
    const st = useEditor.getState();
    const sz = size(fv);
    if (n.kind === 'pan') st.setView((v) => ({ ...v, panX: v.panX + dx, panY: v.panY + dy }));
    else if (n.kind === 'dolly') st.setView((v) => zoomViewAt(v, Math.exp((dx - dy) * 0.005), sz.canvasW / 2, sz.canvasH / 2, sz));
    else st.setView((v) => rotateViewAt(v, dx * 0.005, sz.canvasW / 2, sz.canvasH / 2, sz));
  }
  requestRender();
}

export function navUp(): boolean {
  if (!nav) return false;
  if (nav.camGesture) docStore.endGesture();
  nav = null;
  return true;
}

export function navWheel(pane: PaneId, e: WheelEvent, px: number, py: number, fv: FrameView): boolean {
  const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
  if (pane === 'work') {
    useView3d.setState((s) => ({ work: { ...s.work, distance: Math.max(1, s.work.distance / factor) } }));
    requestRender();
    return true;
  }
  if (e.altKey && !renderCamLocked() && currentScene().camera) {
    docStore.beginGesture('Dolly camera');
    moveRenderCamera('dolly', 0, (1 - factor) * 300, fv);
    docStore.endGesture();
    requestRender();
    return true;
  }
  void px;
  void py;
  return false;
}

function moveOrbit(o: OrbitCamera, kind: NavState['kind'], dx: number, dy: number, fv: FrameView): OrbitCamera {
  if (kind === 'orbit') return { ...o, yaw: o.yaw - dx * 0.3, pitch: Math.max(-89.9, Math.min(89.9, o.pitch + dy * 0.3)) };
  if (kind === 'dolly') return { ...o, distance: Math.max(1, o.distance * Math.exp((dy - dx) * 0.005)) };
  // pan: move the target in the camera plane so the scene follows the pointer
  const cam = fv.vp.camera;
  const upp = (o.projection === 'orthographic' ? 1 : o.distance) / fv.vp.pxScale;
  const right = axisOf(cam.world, 0), up = axisOf(cam.world, 1);
  return { ...o, target: add(o.target, add(scale(right, -dx * upp), scale(up, dy * upp))) };
}

/** Move the (unlocked) render camera node: tumble about the focus point, track, dolly. */
function moveRenderCamera(kind: NavState['kind'], dx: number, dy: number, fv: FrameView): void {
  const scene = currentScene();
  const cam = scene.camera;
  if (!cam) return;
  const node = docStore.doc.nodes.find((n) => n.id === cam.node.id) as CameraNode | undefined;
  if (!node) return;
  const W = cam.world as M4;
  const pos = getTranslation(W);
  const fwd = scale(axisOf(W, 2), -1);
  const focus = Math.max(1, (node.focusDistance as number) || 1000);
  let delta = m4();
  if (kind === 'orbit') {
    const pivot = add(pos, scale(fwd, focus));
    const R = m4mul(fromTRS([0, 0, 0], axisAngleMat([0, 1, 0], -dx * 0.005), [1, 1, 1]), fromTRS([0, 0, 0], axisAngleMat(axisOf(W, 0), -dy * 0.005), [1, 1, 1]));
    const a = m4(), b = m4();
    a[12] = pivot[0]; a[13] = pivot[1]; a[14] = pivot[2];
    b[12] = -pivot[0]; b[13] = -pivot[1]; b[14] = -pivot[2];
    delta = m4mul(m4mul(a, R), b);
  } else if (kind === 'pan') {
    const upp = focus / fv.vp.pxScale;
    const mv = add(scale(axisOf(W, 0), -dx * upp), scale(axisOf(W, 1), dy * upp));
    delta[12] = mv[0]; delta[13] = mv[1]; delta[14] = mv[2];
  } else {
    const mv = scale(fwd, (dy - dx) * focus * 0.005 * -1);
    delta[12] = mv[0]; delta[13] = mv[1]; delta[14] = mv[2];
  }
  const newWorld = m4mul(delta, W);
  const parentWorld = node.parent ? ((scene.worldMatrices.get(node.parent) as M4 | undefined) ?? null) : null;
  docStore.execute(setProperty(node.id, 'transform', localFromWorld(newWorld, parentWorld, node.transform), 'Move camera'));
}

// ---------------------------------------------------------------- framing

/** World points that represent the selection (or everything). */
export function framingPoints(scene: EvaluatedScene, ids: Id[] | 'all'): Vec3[] {
  const pts: Vec3[] = [];
  const want = ids === 'all' ? null : new Set(ids);
  for (const es of scene.strokes) {
    if (want && !want.has(es.stroke.id)) continue;
    const p = es.stroke.curve.points;
    for (let i = 0; i + 2 < p.length; i += 9) pts.push(transformPoint(es.model, [p[i], p[i + 1], p[i + 2]]));
  }
  for (const n of docStore.doc.nodes) {
    if (want ? !want.has(n.id) : n.type === 'camera') continue;
    const w = scene.worldMatrices.get(n.id);
    if (!w) continue;
    pts.push(getTranslation(w));
    if (n.type === 'surface' && (n as SceneNode & { shape?: string }).shape !== 'plane') {
      for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as Vec3[]) pts.push(transformPoint(w, d));
    }
  }
  return pts;
}

/** F / A in the work pane: move the orbit centre to the target and fit it. */
export function frameWork(ids: Id[] | 'all'): boolean {
  const scene = currentScene();
  const b = boundsSphere(framingPoints(scene, ids));
  if (!b) return false;
  useView3d.setState((s) => ({ work: { ...s.work, target: b.centre, distance: frameDistance(b.radius, s.work.fovY) } }));
  requestRender();
  return true;
}

/** F / A in the render pane: fit the 2D view to the selection (the camera does not move). */
export function frameRenderView(ids: Id[] | 'all', canvasW: number, canvasH: number): boolean {
  const scene = currentScene();
  const pts = framingPoints(scene, ids);
  if (!pts.length) return false;
  const base = frameView(scene, canvasW, canvasH, identityView(), sceneCamera(scene));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    const c = worldToCanvas(p, base.vp, base.size);
    if (!c) continue;
    x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); x1 = Math.max(x1, c[0]); y1 = Math.max(y1, c[1]);
  }
  if (!isFinite(x0)) return false;
  const w = Math.max(20, x1 - x0), h = Math.max(20, y1 - y0);
  const zoom = Math.min(64, Math.max(0.05, Math.min(canvasW / w, canvasH / h) * 0.8));
  const cx = (x0 + x1) / 2 - canvasW / 2, cy = (y0 + y1) / 2 - canvasH / 2;
  useEditor.getState().setView({ ...identityView(), zoom, panX: -cx * zoom, panY: -cy * zoom });
  requestRender();
  return true;
}

// ---------------------------------------------------------------- follow-view page

/** Camera shown by a pane. */
export function paneCamera(pane: PaneId, scene: EvaluatedScene): CameraState {
  return pane === 'work' ? workCamera() : sceneCamera(scene);
}

const viewKey = (cam: CameraState) => Array.from(cam.world).map((v) => v.toFixed(3)).join(',');

/** Centre of the most recent stroke (pivot "last stroke"). */
function lastStrokeCentre(scene: EvaluatedScene): Vec3 | null {
  const last = docStore.doc.strokes[docStore.doc.strokes.length - 1];
  if (!last) return null;
  const es = scene.strokes.find((s) => s.stroke.id === last.id);
  if (!es) return null;
  const p = last.curve.points;
  const mid = Math.floor(last.curve.count / 2) * 9;
  return transformPoint(es.model, [p[mid] ?? 0, p[mid + 1] ?? 0, p[mid + 2] ?? 0]);
}

/**
 * Follow View mode: on the first stroke from a new view, create a camera-facing plane at the
 * chosen depth (or through the pivot) and make it active. Returns the new surface id, if any.
 * Its own undo step ("New page") precedes the stroke.
 */
export function maybeCreateFollowPage(pane: PaneId): Id | null {
  const st = useView3d.getState();
  if (st.followMode !== 'follow') return null;
  const scene = currentScene();
  const cam = paneCamera(pane, scene);
  const key = viewKey(cam);
  const activeId = activeSurfaceId();
  const active = docStore.doc.nodes.find((n) => n.id === activeId);
  if (active && active.followView === key) return null;
  const W = cam.world as M4;
  const camPos = getTranslation(W);
  const fwd = normalize(scale(axisOf(W, 2), -1));
  let depth = st.followDepth;
  if (depth === null) {
    const pivot = (st.followPivot === 'lastStroke' ? lastStrokeCentre(scene) : null) ?? [0, 0, 0];
    depth = Math.max(1, (pivot[0] - camPos[0]) * fwd[0] + (pivot[1] - camPos[1]) * fwd[1] + (pivot[2] - camPos[2]) * fwd[2]);
  }
  const pos = add(camPos, scale(fwd, depth));
  // the page faces the camera: its axes are the camera's (normalised; camera scale ignored)
  const x = axisOf(W, 0), y = axisOf(W, 1), z = axisOf(W, 2);
  const world = fromTRS(pos, [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]], [1, 1, 1]);
  const id = createSurfaceNode('plane', 'Page', localFromWorld(world, null), { followView: key, followDepth: Math.round(depth * 1000) / 1000 });
  return id;
}

let createSurfaceImpl: (shape: string, name: string, transform: SceneNode['transform'], extra: Record<string, unknown>) => Id = () => '';
/** Injected by sceneCommands.ts (avoids an import cycle). */
export function setCreateSurfaceImpl(fn: typeof createSurfaceImpl) {
  createSurfaceImpl = fn;
}
function createSurfaceNode(shape: string, name: string, transform: SceneNode['transform'], extra: Record<string, unknown>): Id {
  return createSurfaceImpl(shape, name, transform, extra);
}

/** Depth of a node's pivot from the pane camera (for the depth slider). */
export function surfaceDepth(id: Id, pane: PaneId = 'render'): number | null {
  const scene = currentScene();
  const w = scene.worldMatrices.get(id);
  if (!w) return null;
  const cam = paneCamera(pane, scene);
  return depthOf(getTranslation(w), { world: cam.world, projection: cam.projection });
}

export { sub };

// ---------------------------------------------------------------- brush helpers

export interface BrushScales {
  /** Brush width (units at the Home Plane / frame px) -> stored local width. */
  width: number;
  /** Canvas px -> local units at the hit (fit tolerance, sample spacing). */
  perCanvasPx: number;
}

/**
 * Scales for a stroke starting at a canvas pixel: surfaces can be scaled (a sphere is a unit
 * sphere scaled by its radius) or far away, so brush sizes given in frame pixels are converted to
 * the active surface's local units here. Returns unit scales when nothing is hit.
 */
export function brushScalesAt(fv: FrameView, px: number, py: number): BrushScales {
  const scene = currentScene();
  const hit = hitActiveSurface(fv, scene, px, py);
  if (!hit) return { width: 1, perCanvasPx: 1 / Math.max(1e-9, fv.vp.pxScale) };
  const width = widthScaleAt(fv, scene, hit.surfaceId, hit.local, hit.world);
  const world = (scene.worldMatrices.get(hit.surfaceId) as M4 | undefined) ?? m4();
  const node = scene.nodes.get(hit.surfaceId) as unknown as SurfaceParams | undefined;
  const fr = shapeFor(node ?? { shape: 'plane' }).frame(hit.local);
  const localScale = (len(transformDir(world, fr.tangentU)) + len(transformDir(world, fr.tangentV))) / 2 || 1;
  const c = worldToCanvas(hit.world, fv.vp, fv.size);
  const w = fv.vp.camera.projection === 'orthographic' ? 1 : (c?.[2] ?? 1);
  return { width, perCanvasPx: w / Math.max(1e-9, fv.vp.pxScale) / localScale };
}

/** Brush with every length-like setting converted by `k` (local units per brush unit). */
export function scaleBrush<B extends { width: number; speedMax: number; distanceRepeat: number; randomFrequency: number }>(b: B, k: number): B {
  if (Math.abs(k - 1) < 1e-9) return b;
  return { ...b, width: b.width * k, speedMax: b.speedMax * k, distanceRepeat: b.distanceRepeat * k, randomFrequency: b.randomFrequency / k };
}

/** Surface normal (surface-local) at each curve anchor, 3 numbers per anchor: stored as stroke.normals. */
export function surfaceNormals(surfaceId: Id, points: readonly number[]): number[] {
  const node = currentScene().nodes.get(surfaceId) as unknown as SurfaceParams | undefined;
  const shape = shapeFor(node ?? { shape: 'plane' });
  const out: number[] = [];
  for (let i = 0; i + 2 < points.length; i += 9) {
    const n = shape.frame([points[i], points[i + 1], points[i + 2]]).normal;
    out.push(...n.map((v) => Math.round(v * 1e5) / 1e5));
  }
  return out;
}
