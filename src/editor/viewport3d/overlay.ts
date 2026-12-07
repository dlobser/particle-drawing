/**
 * 2D overlay drawing for the 3D panes (never rendered to files): surface guides (grid / contour
 * lines), the resolution gate with the outside dimmed (panes looking through a render camera), the
 * frustums of the other cameras with their names (every pane; the camera a pane looks through is
 * hidden), and rig locators with lines to their parents (work camera).
 */
import type { CameraNode, Id, SceneNode, Vec3 } from '../../core';
import { cameraFromNode, FIT_MARGIN, fitScale, worldToCanvas, type CameraState } from '../../engine/camera';
import type { EvaluatedScene } from '../../engine/evaluate';
import type { FrameView } from '../../engine/frameCamera';
import { frustumCorners } from '../../engine/scene/cameras';
import { getTranslation, transformPoint, type M4 } from '../../engine/scene/xform';
import { drawMotionPaths } from '../keys/motionPath';
import { useEditor } from '../state/editorStore';
import { activeSurfaceId, docStore } from '../state/session';
import { helperShown, helpersOn } from './helpers';
import { paneLook } from './paneControl';
import { useView3d, type PaneId } from './view3dStore';

type G = CanvasRenderingContext2D;

const dpr = () => globalThis.devicePixelRatio || 1;

/** Draw a world-space polyline, breaking where points fall behind the camera. */
function polyline(g: G, fv: FrameView, pts: Vec3[], closed = false) {
  let started = false;
  g.beginPath();
  const all = closed ? [...pts, pts[0]] : pts;
  for (const p of all) {
    const c = worldToCanvas(p, fv.vp, fv.size);
    if (!c || c[2] < fv.vp.camera.near) {
      started = false;
      continue;
    }
    if (!started) g.moveTo(c[0], c[1]);
    else g.lineTo(c[0], c[1]);
    started = true;
  }
  g.stroke();
}

function surfaceGuides(g: G, fv: FrameView, node: SceneNode, world: M4, active: boolean, opacity: number) {
  const shape = (node.shape as string) ?? 'plane';
  g.strokeStyle = active ? `rgba(64,160,255,${Math.min(1, opacity * 1.6)})` : `rgba(160,160,170,${opacity})`;
  g.lineWidth = dpr();
  const W = (p: Vec3) => transformPoint(world, p);
  const N = 48;
  if (shape === 'sphere') {
    for (let k = 1; k < 6; k++) {
      const lat = -Math.PI / 2 + (k * Math.PI) / 6;
      const ring: Vec3[] = [];
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        ring.push(W([Math.cos(lat) * Math.sin(a), Math.sin(lat), Math.cos(lat) * Math.cos(a)]));
      }
      polyline(g, fv, ring, true);
    }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const mer: Vec3[] = [];
      for (let i = 0; i <= N / 2; i++) {
        const lat = -Math.PI / 2 + (i / (N / 2)) * Math.PI;
        mer.push(W([Math.cos(lat) * Math.sin(a), Math.sin(lat), Math.cos(lat) * Math.cos(a)]));
      }
      polyline(g, fv, mer);
    }
  } else if (shape === 'cylinder') {
    const h = node.extent === 'infinite' || node.extent === undefined ? 2 : ((node.halfHeight as number) ?? 1);
    for (let k = 0; k <= 4; k++) {
      const y = -h + (k / 4) * 2 * h;
      const ring: Vec3[] = [];
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        ring.push(W([Math.sin(a), y, Math.cos(a)]));
      }
      polyline(g, fv, ring, true);
    }
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      polyline(g, fv, [W([Math.sin(a), -h, Math.cos(a)]), W([Math.sin(a), h, Math.cos(a)])]);
    }
  } else {
    const { width, height } = docStore.doc.settings;
    const step = 120;
    const hx = Math.ceil(width / step / 2) * step, hy = Math.ceil(height / step / 2) * step;
    for (let x = -hx; x <= hx; x += step) polyline(g, fv, [W([x, -hy, 0]), W([x, hy, 0])]);
    for (let y = -hy; y <= hy; y += step) polyline(g, fv, [W([-hx, y, 0]), W([hx, y, 0])]);
  }
}

/** Frame rectangle of the render camera in canvas px (y down) for the current 2D view. */
export function gateRect(fv: FrameView): [number, number][] {
  const s = fv.size;
  const v = fv.vp.viewTransform;
  const k = fitScale(s) * v.zoom;
  const c = Math.cos(v.rotation), sn = Math.sin(v.rotation);
  const f = v.flip ? -1 : 1;
  const out: [number, number][] = [];
  for (const [nx, ny] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
    const fx = nx * (s.frameW / 2) * f, fy = ny * (s.frameH / 2);
    const rx = (fx * c - fy * sn) * k, ry = (fx * sn + fy * c) * k;
    out.push([s.canvasW / 2 + v.panX + rx, s.canvasH / 2 + v.panY - ry]);
  }
  return out;
}

function drawGate(g: G, fv: FrameView, unlocked: boolean, overscan: number) {
  const r = gateRect(fv);
  const s = fv.size;
  const cx = (r[0][0] + r[2][0]) / 2, cy = (r[0][1] + r[2][1]) / 2;
  const grow = (q: [number, number][], f: number) => q.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f] as [number, number]);
  const path = (q: [number, number][]) => {
    g.moveTo(q[0][0], q[0][1]);
    for (let i = 1; i < 4; i++) g.lineTo(q[i][0], q[i][1]);
    g.closePath();
  };
  const outer = overscan > 0 ? grow(r, 1 + overscan) : r;
  g.save();
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.beginPath();
  g.rect(0, 0, s.canvasW, s.canvasH);
  path(outer);
  g.fill('evenodd');
  if (overscan > 0) {
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.beginPath();
    path(outer);
    path(r);
    g.fill('evenodd');
  }
  g.strokeStyle = unlocked ? '#ff3b30' : 'rgba(255,255,255,0.35)';
  g.lineWidth = (unlocked ? 3 : 1) * dpr();
  g.beginPath();
  path(r);
  g.stroke();
  g.restore();
}

function drawFrustum(g: G, fv: FrameView, cam: CameraState, aspect: number, depth: number, color: string) {
  const c = frustumCorners(cam, aspect, Math.min(depth * 0.05, 50), depth);
  const pos = getTranslation(cam.world);
  g.strokeStyle = color;
  g.lineWidth = 1.5 * dpr();
  polyline(g, fv, c.slice(0, 4), true);
  polyline(g, fv, c.slice(4, 8), true);
  for (let i = 4; i < 8; i++) polyline(g, fv, [pos, c[i]]);
  // "up" triangle above the frame
  const top = [c[4], c[5]];
  const mid: Vec3 = [(top[0][0] + top[1][0]) / 2, (top[0][1] + top[1][1]) / 2, (top[0][2] + top[1][2]) / 2];
  const up: Vec3 = [cam.world[4], cam.world[5], cam.world[6]];
  const hw = Math.hypot(top[1][0] - top[0][0], top[1][1] - top[0][1], top[1][2] - top[0][2]) * 0.1;
  const tip: Vec3 = [mid[0] + up[0] * hw, mid[1] + up[1] * hw, mid[2] + up[2] * hw];
  const l: Vec3 = [mid[0] - (top[1][0] - top[0][0]) * 0.1, mid[1] - (top[1][1] - top[0][1]) * 0.1, mid[2] - (top[1][2] - top[0][2]) * 0.1];
  const rr: Vec3 = [mid[0] + (top[1][0] - top[0][0]) * 0.1, mid[1] + (top[1][1] - top[0][1]) * 0.1, mid[2] + (top[1][2] - top[0][2]) * 0.1];
  polyline(g, fv, [l, tip, rr]);
}

/** Frustums of every camera but the one the pane looks through; names beside the apex when `names`. */
function drawCameraFrustums(g: G, fv: FrameView, scene: EvaluatedScene, hide: Id | undefined, shotId: Id | undefined, selection: Set<Id>, unlocked: boolean, names: boolean) {
  const aspect = scene.settings.width / scene.settings.height;
  const d = dpr();
  for (const n of docStore.doc.nodes) {
    if (n.type !== 'camera' || n.id === hide || n.visible === false) continue;
    const world = scene.worldMatrices.get(n.id);
    if (!world) continue;
    const node = (scene.nodes.get(n.id) ?? n) as CameraNode;
    const cam = cameraFromNode(node, world, scene.settings.height);
    const depth = Math.max(10, Number(node.focusDistance) || 1000);
    const sel = selection.has(n.id);
    const shot = n.id === shotId;
    const color = sel ? '#40a0ff' : shot ? (unlocked ? '#ff3b30' : 'rgba(255,170,60,0.9)') : 'rgba(150,190,255,0.75)';
    drawFrustum(g, fv, cam, aspect, depth, color);
    if (!names) continue;
    const c = worldToCanvas(getTranslation(world), fv.vp, fv.size);
    if (!c || c[2] < fv.vp.camera.near) continue;
    g.fillStyle = color;
    g.beginPath();
    g.rect(c[0] - 5 * d, c[1] - 3.5 * d, 10 * d, 7 * d);
    g.fill();
    g.font = `${10 * d}px sans-serif`;
    g.fillText(shot ? `${n.name} (shot)` : n.name, c[0] + 8 * d, c[1] - 5 * d);
  }
}

function drawLocators(g: G, fv: FrameView, scene: EvaluatedScene, selection: Set<Id>) {
  const d = dpr();
  g.lineWidth = d;
  for (const n of docStore.doc.nodes) {
    if (n.visible === false) continue;
    const w = scene.worldMatrices.get(n.id);
    if (!w) continue;
    const c = worldToCanvas(getTranslation(w), fv.vp, fv.size);
    if (!c || c[2] < fv.vp.camera.near) continue;
    const sel = selection.has(n.id);
    // parent line
    if (n.parent) {
      const pw = scene.worldMatrices.get(n.parent);
      const pc = pw ? worldToCanvas(getTranslation(pw), fv.vp, fv.size) : null;
      if (pc && pc[2] >= fv.vp.camera.near) {
        g.strokeStyle = 'rgba(255,200,80,0.5)';
        g.setLineDash([4 * d, 4 * d]);
        g.beginPath();
        g.moveTo(pc[0], pc[1]);
        g.lineTo(c[0], c[1]);
        g.stroke();
        g.setLineDash([]);
      }
    }
    g.strokeStyle = sel ? '#40a0ff' : n.type === 'camera' ? '#ff9f1a' : n.type === 'surface' ? '#8fb8ff' : '#ffd24a';
    g.fillStyle = g.strokeStyle;
    const r = (sel ? 7 : 5) * d;
    g.beginPath();
    if (n.type === 'group') {
      g.moveTo(c[0] - r, c[1]);
      g.lineTo(c[0] + r, c[1]);
      g.moveTo(c[0], c[1] - r);
      g.lineTo(c[0], c[1] + r);
      g.stroke();
    } else if (n.type === 'camera') {
      g.rect(c[0] - r, c[1] - r * 0.7, r * 2, r * 1.4);
      g.stroke();
    } else {
      g.arc(c[0], c[1], r * 0.6, 0, Math.PI * 2);
      sel ? g.fill() : g.stroke();
    }
    if (sel || n.type !== 'surface') {
      g.font = `${10 * d}px sans-serif`;
      g.fillText(n.name, c[0] + r + 3 * d, c[1] - r);
    }
  }
}

/** Extra pane overlays registered by features (forces and fields: editor/forces/overlay.ts). */
export const paneOverlayHooks: ((pane: PaneId, g: G, fv: FrameView, scene: EvaluatedScene) => void)[] = [];

/** Overlay for one pane, drawn after that pane's frame (before tool overlays). */
export function drawPaneOverlay(pane: PaneId, g: G, fv: FrameView, scene: EvaluatedScene): void {
  const v3 = useView3d.getState();
  const selection = new Set(useEditor.getState().selection);
  const activeId = activeSurfaceId();
  const home = docStore.doc.nodes.find((n) => n.type === 'surface');
  const look = paneLook(pane, scene);
  const camLook = look.kind === 'camera';
  // surface guides
  if (v3.guideOpacity > 0 && helperShown('surfaces')) {
    for (const n of docStore.doc.nodes) {
      if (n.type !== 'surface' || n.visible === false) continue;
      const isActive = n.id === activeId;
      // through a render camera only the active surface shows, and not the Home Plane facing the camera
      if (camLook && (!isActive || (n.id === home?.id && n.shape === 'plane'))) continue;
      const w = scene.worldMatrices.get(n.id) as M4 | undefined;
      if (w) surfaceGuides(g, fv, scene.nodes.get(n.id) ?? n, w, isActive, v3.guideOpacity * (camLook ? 0.6 : 1));
    }
  }
  if (helpersOn()) drawMotionPaths(g, fv);
  if (helperShown('forces')) for (const hook of paneOverlayHooks) hook(pane, g, fv, scene);
  const cams = helperShown('cameras');
  if (camLook) {
    // other cameras (the one looked through is hidden), then the gate on top
    if (cams) drawCameraFrustums(g, fv, scene, look.id, look.shotId, selection, v3.renderCamUnlocked, true);
    if (v3.gate) drawGate(g, fv, v3.renderCamUnlocked, v3.overscan);
    else if (v3.renderCamUnlocked) drawGate(g, { ...fv }, true, 0);
    return;
  }
  // work camera: every camera's frustum (names come with the locators), locators
  if (cams) {
    drawCameraFrustums(g, fv, scene, undefined, look.shotId, selection, v3.renderCamUnlocked, false);
    drawLocators(g, fv, scene, selection);
  }
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.font = `${11 * dpr()}px sans-serif`;
  g.fillText('Work camera', 10 * dpr(), fv.size.canvasH - 10 * dpr());
}

export { FIT_MARGIN };
