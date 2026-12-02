/**
 * Camera helpers (pure): active render camera from cut markers, the work camera as an orbit rig,
 * framing, quick views. Cameras look down their local -Z with +Y up.
 */
import { mat4 } from 'gl-matrix';
import { homePlaneDistance } from '../../core/camera';
import type { Id, SceneNode, Settings, Vec3 } from '../../core/types';
import type { CameraState } from '../camera';
import { eulerToMat3 } from './euler';
import { add, fromTRS, scale, type M4 } from './xform';

/** Camera cut marker: from frame `t` on, `camera` is the active render camera. */
export interface CameraCut {
  t: number;
  camera: Id;
}

export function cameraCuts(settings: Settings): CameraCut[] {
  const c = settings.cameraCuts;
  return Array.isArray(c) ? (c as CameraCut[]).filter((x) => x && typeof x.t === 'number' && typeof x.camera === 'string') : [];
}

/** Active render camera at a frame: the last cut at or before the frame, else the first camera. */
export function activeRenderCameraId(nodes: readonly SceneNode[], settings: Settings, frame: number): Id | undefined {
  const cams = nodes.filter((n) => n.type === 'camera');
  if (!cams.length) return undefined;
  const cuts = cameraCuts(settings).slice().sort((a, b) => a.t - b.t);
  let id: Id | undefined;
  for (const c of cuts) if (c.t <= frame + 1e-6 && cams.some((n) => n.id === c.camera)) id = c.camera;
  return id ?? cams[0].id;
}

// ------------------------------------------------------------------ look through (view state)

/**
 * What a viewport pane looks through (editor view state, never in the document): 'shot' follows
 * the camera cuts, 'work' is the editor's orbit camera, `cam:<id>` is one render camera.
 */
export type LookThrough = 'shot' | 'work' | `cam:${string}`;

export const lookAtCamera = (id: Id): LookThrough => `cam:${id}`;

/** Camera id of a `cam:<id>` look, else null. */
export function lookCameraId(look: LookThrough | string | undefined): Id | null {
  return typeof look === 'string' && look.startsWith('cam:') && look.length > 4 ? look.slice(4) : null;
}

export type ResolvedLook =
  | { kind: 'work'; shotId: Id | undefined }
  /** `id` undefined = no camera in the document (default camera). `followsShot`: the look is 'shot'. */
  | { kind: 'camera'; id: Id | undefined; shotId: Id | undefined; followsShot: boolean };

/**
 * Camera a pane shows at a frame: 'shot' (or a camera that no longer exists) resolves through the
 * cuts, `cam:<id>` to that camera, 'work' to the work camera. Pure.
 */
export function resolveLook(look: LookThrough | string | undefined, nodes: readonly SceneNode[], settings: Settings, frame: number): ResolvedLook {
  const shotId = activeRenderCameraId(nodes, settings, frame);
  if (look === 'work') return { kind: 'work', shotId };
  const id = lookCameraId(look);
  if (id && nodes.some((n) => n.id === id && n.type === 'camera')) return { kind: 'camera', id, shotId, followsShot: false };
  return { kind: 'camera', id: shotId, shotId, followsShot: true };
}

/** True when the pane shows something other than the camera the shot uses at this frame. */
export function looksAwayFromShot(r: ResolvedLook): boolean {
  return r.kind === 'work' ? false : !r.followsShot && r.id !== r.shotId;
}

/**
 * Next / previous look when cycling: render cameras in document order, then the work camera. A
 * 'shot' look counts as the camera the shot uses now.
 */
export function cycleLook(r: ResolvedLook, cameraIds: readonly Id[], dir: 1 | -1): LookThrough {
  const order: LookThrough[] = [...cameraIds.map(lookAtCamera), 'work'];
  const cur: LookThrough = r.kind === 'work' ? 'work' : r.id ? lookAtCamera(r.id) : 'work';
  const i = order.indexOf(cur);
  const n = order.length;
  return order[(((i < 0 ? 0 : i) + dir) % n + n) % n];
}

/** Cuts after "use this camera for the whole shot": a single cut at the first frame. */
export function wholeShotCuts(cameraId: Id, firstFrame = 0): CameraCut[] {
  return [{ t: firstFrame, camera: cameraId }];
}

/** Work camera: an orbit rig held in editor state (never in the document). */
export interface OrbitCamera {
  target: Vec3;
  distance: number;
  /** Degrees around world Y (0 = looking down -Z from +Z). */
  yaw: number;
  /** Degrees, positive looks down from above. */
  pitch: number;
  projection: 'perspective' | 'orthographic';
  /** Vertical field of view, radians. */
  fovY: number;
}

export function defaultOrbit(frameH: number): OrbitCamera {
  const d = homePlaneDistance(35, frameH);
  return { target: [0, 0, 0], distance: d * 1.6, yaw: 35, pitch: 20, projection: 'perspective', fovY: 2 * Math.atan(12 / 35) };
}

export function orbitWorld(o: OrbitCamera): M4 {
  // rotate pitch about X (negative looks down), then yaw about Y
  const r = eulerToMat3([-o.pitch, o.yaw, 0], 'XYZ');
  const back: Vec3 = [r[0][2], r[1][2], r[2][2]]; // local +Z in world
  const pos = add(o.target, scale(back, o.distance));
  return fromTRS(pos, r, [1, 1, 1]);
}

export function orbitCameraState(o: OrbitCamera): CameraState {
  const orthoHeight = 2 * o.distance * Math.tan(o.fovY / 2);
  return { projection: o.projection, world: orbitWorld(o) as unknown as mat4, fovY: o.fovY, orthoHeight, near: Math.max(0.5, o.distance / 1000), far: o.distance * 1000 + 1e5 };
}

/** Orbit with a world-space look direction: yaw/pitch from a camera world matrix. */
export function orbitFromWorld(world: ArrayLike<number>, distance: number, base: OrbitCamera): OrbitCamera {
  const z: Vec3 = [world[8], world[9], world[10]];
  const pos: Vec3 = [world[12], world[13], world[14]];
  const pitch = (Math.asin(Math.max(-1, Math.min(1, z[1]))) * 180) / Math.PI;
  const yaw = (Math.atan2(z[0], z[2]) * 180) / Math.PI;
  return { ...base, yaw, pitch, distance, target: add(pos, scale(z, -distance)) };
}

export type QuickView = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';

export function quickView(o: OrbitCamera, v: QuickView): OrbitCamera {
  const table: Record<QuickView, [number, number]> = { front: [0, 0], back: [180, 0], left: [-90, 0], right: [90, 0], top: [0, 89.999], bottom: [0, -89.999] };
  const [yaw, pitch] = table[v];
  return { ...o, yaw, pitch };
}

/** Distance at which a sphere of `radius` fills the view. */
export function frameDistance(radius: number, fovY: number, aspect = 16 / 9): number {
  const f = Math.min(fovY, 2 * Math.atan(Math.tan(fovY / 2) * aspect));
  return Math.max(1, radius / Math.sin(f / 2)) * 1.1;
}

/** Bounding sphere of world points. */
export function boundsSphere(points: Vec3[]): { centre: Vec3; radius: number } | null {
  if (!points.length) return null;
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], p[k]);
    max[k] = Math.max(max[k], p[k]);
  }
  const centre: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(1, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  return { centre, radius };
}

/**
 * World-space corners of a camera's view frustum (near rectangle at `nearD`, far rectangle at
 * `farD`), for drawing the render camera in the work view. Order: near TL TR BR BL, far TL TR BR BL.
 */
export function frustumCorners(cam: CameraState, aspect: number, nearD: number, farD: number): Vec3[] {
  const out: Vec3[] = [];
  for (const d of [nearD, farD]) {
    let hh: number, hw: number;
    if (cam.projection === 'orthographic') {
      hh = cam.orthoHeight / 2;
    } else hh = Math.tan(cam.fovY / 2) * d;
    hw = hh * aspect;
    for (const [x, y] of [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]]) {
      const w = cam.world;
      const p: Vec3 = [x, y, -d];
      out.push([
        w[0] * p[0] + w[4] * p[1] + w[8] * p[2] + w[12],
        w[1] * p[0] + w[5] * p[1] + w[9] * p[2] + w[13],
        w[2] * p[0] + w[6] * p[1] + w[10] * p[2] + w[14],
      ]);
    }
  }
  return out;
}
