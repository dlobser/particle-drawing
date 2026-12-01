/**
 * Camera and view maths (pure, no GPU).
 *
 * Camera: a perspective or orthographic projection for the project frame aspect, placed by a world
 * matrix (camera looks down its local -Z, +Y up).
 * View: a 2D transform of the rendered picture inside the canvas (pan, zoom, rotate, flip). It is
 * applied after projection, so it never moves the camera and never changes what the camera sees.
 *
 * Canvas pixel coordinates in this module are CSS-pixel-independent "device pixels" with origin at
 * the top-left, y down (same as PointerEvent offsetX/Y times devicePixelRatio).
 */
import { mat4, vec4 } from 'gl-matrix';
import { fovYFromFocalLength, SENSOR_HEIGHT_MM } from '../core/camera';
import type { CameraNode, Vec3 } from '../core/types';

export interface CameraState {
  projection: 'perspective' | 'orthographic';
  /** Camera-to-world matrix (column-major, gl-matrix layout). */
  world: mat4;
  /** Vertical field of view in radians (perspective). */
  fovY: number;
  /** Visible height in world units (orthographic). */
  orthoHeight: number;
  near: number;
  far: number;
}

export interface ViewTransform {
  /** Offset of the picture centre from the canvas centre, device px, y down. */
  panX: number;
  panY: number;
  /** 1 = project frame fits the canvas with a margin. */
  zoom: number;
  /** Radians, counter-clockwise on screen. */
  rotation: number;
  /** Mirror left-right. */
  flip: boolean;
}

export const identityView = (): ViewTransform => ({ panX: 0, panY: 0, zoom: 1, rotation: 0, flip: false });

export interface FrameSize {
  /** Project frame size in px (settings.width/height). */
  frameW: number;
  frameH: number;
  /** Canvas size in device px. */
  canvasW: number;
  canvasH: number;
}

export const FIT_MARGIN = 0.92;

export function cameraFromNode(node: CameraNode, world: mat4, frameH: number): CameraState {
  return {
    projection: node.projection === 'orthographic' ? 'orthographic' : 'perspective',
    world: mat4.clone(world),
    fovY: fovYFromFocalLength((node.focalLength ?? 35) * (SENSOR_HEIGHT_MM / ((node.sensorHeight as number | undefined) ?? SENSOR_HEIGHT_MM))),
    orthoHeight: (node.orthoHeight as number | undefined) ?? frameH,
    near: node.near ?? 1,
    far: node.far ?? 100000,
  };
}

export function viewMatrix(cam: CameraState): mat4 {
  const out = mat4.create();
  mat4.invert(out, cam.world);
  return out;
}

/** Projection for the project frame's aspect (before the 2D view transform). */
export function projectionMatrix(cam: CameraState, frameW: number, frameH: number): mat4 {
  const out = mat4.create();
  const aspect = frameW / frameH;
  if (cam.projection === 'orthographic') {
    const h = cam.orthoHeight / 2, w = h * aspect;
    mat4.orthoZO(out, -w, w, -h, h, cam.near, cam.far);
  } else {
    mat4.perspectiveZO(out, cam.fovY, aspect, cam.near, cam.far);
  }
  return out;
}

/** Scale from project-frame pixels to canvas pixels at zoom 1. */
export function fitScale(s: FrameSize): number {
  return Math.min(s.canvasW / s.frameW, s.canvasH / s.frameH) * FIT_MARGIN;
}

/**
 * 2D view matrix in clip space: maps frame NDC to canvas NDC (x' = a x + b y + tx w, ...).
 */
export function viewMatrix2D(v: ViewTransform, s: FrameSize): mat4 {
  const k = fitScale(s) * v.zoom;
  const c = Math.cos(v.rotation), sn = Math.sin(v.rotation);
  const f = v.flip ? -1 : 1;
  // frame NDC -> frame px: diag(W/2, H/2); flip; rotate; scale k; -> canvas NDC: diag(2/cw, 2/ch)
  const sx = s.frameW / 2, sy = s.frameH / 2;
  const ix = 2 / s.canvasW, iy = 2 / s.canvasH;
  const a = ix * k * c * f * sx;
  const b = ix * k * -sn * sy;
  const cc = iy * k * sn * f * sx;
  const d = iy * k * c * sy;
  const tx = v.panX * ix;
  const ty = -v.panY * iy;
  // column-major
  return mat4.fromValues(a, cc, 0, 0, b, d, 0, 0, 0, 0, 1, 0, tx, ty, 0, 1);
}

export interface ViewProjection {
  view: mat4;
  /** projection with the 2D view transform folded in. */
  proj: mat4;
  /** proj * view */
  viewProj: mat4;
  invViewProj: mat4;
  /** Canvas px per view-space unit at w = 1 (for sizes and min-pixel clamps). */
  pxScale: number;
  camera: CameraState;
  viewTransform: ViewTransform;
}

export function computeViewProjection(cam: CameraState, v: ViewTransform, s: FrameSize): ViewProjection {
  const view = viewMatrix(cam);
  const base = projectionMatrix(cam, s.frameW, s.frameH);
  const proj = mat4.multiply(mat4.create(), viewMatrix2D(v, s), base);
  const viewProj = mat4.multiply(mat4.create(), proj, view);
  const invViewProj = mat4.invert(mat4.create(), viewProj) ?? mat4.create();
  const pxScale = base[5] * (s.frameH / 2) * fitScale(s) * v.zoom;
  return { view, proj, viewProj, invViewProj, pxScale, camera: cam, viewTransform: v };
}

/** Canvas px (y down) -> canvas NDC. */
export function canvasToNdc(px: number, py: number, s: FrameSize): [number, number] {
  return [(px / s.canvasW) * 2 - 1, 1 - (py / s.canvasH) * 2];
}

/** World point -> canvas px (y down) and clip w. Returns null behind the camera. */
export function worldToCanvas(p: Vec3, vp: ViewProjection, s: FrameSize): [number, number, number] | null {
  const c = vec4.transformMat4(vec4.create(), [p[0], p[1], p[2], 1], vp.viewProj);
  if (c[3] <= 1e-9) return null;
  const nx = c[0] / c[3], ny = c[1] / c[3];
  return [((nx + 1) / 2) * s.canvasW, ((1 - ny) / 2) * s.canvasH, c[3]];
}

export interface Ray {
  origin: Vec3;
  dir: Vec3;
}

/** Canvas px (y down) -> project-frame NDC, undoing the 2D view transform (float64 maths). */
export function canvasToFrameNdc(px: number, py: number, v: ViewTransform, s: FrameSize): [number, number] {
  const k = fitScale(s) * v.zoom;
  // canvas px relative to centre, y up, minus pan
  const qx = px - s.canvasW / 2 - v.panX;
  const qy = s.canvasH / 2 - py + v.panY;
  const c = Math.cos(-v.rotation), sn = Math.sin(-v.rotation);
  let fx = (qx * c - qy * sn) / k;
  const fy = (qx * sn + qy * c) / k;
  if (v.flip) fx = -fx;
  return [fx / (s.frameW / 2), fy / (s.frameH / 2)];
}

/** Ray from the camera through a canvas pixel (world space). */
export function canvasRay(px: number, py: number, vp: ViewProjection, s: FrameSize): Ray {
  const cam = vp.camera;
  const [nx, ny] = canvasToFrameNdc(px, py, vp.viewTransform, s);
  const aspect = s.frameW / s.frameH;
  let o: Vec3, d: Vec3;
  if (cam.projection === 'orthographic') {
    const h = cam.orthoHeight / 2;
    o = [nx * h * aspect, ny * h, 0];
    d = [0, 0, -1];
  } else {
    const th = Math.tan(cam.fovY / 2);
    o = [0, 0, 0];
    d = [nx * th * aspect, ny * th, -1];
  }
  const w = cam.world;
  const ow: Vec3 = [
    w[0] * o[0] + w[4] * o[1] + w[8] * o[2] + w[12],
    w[1] * o[0] + w[5] * o[1] + w[9] * o[2] + w[13],
    w[2] * o[0] + w[6] * o[1] + w[10] * o[2] + w[14],
  ];
  const dw: Vec3 = [
    w[0] * d[0] + w[4] * d[1] + w[8] * d[2],
    w[1] * d[0] + w[5] * d[1] + w[9] * d[2],
    w[2] * d[0] + w[6] * d[1] + w[10] * d[2],
  ];
  const l = Math.hypot(dw[0], dw[1], dw[2]) || 1;
  return { origin: ow, dir: [dw[0] / l, dw[1] / l, dw[2] / l] };
}

/**
 * Intersect a ray with the z = 0 plane of a surface (given its world matrix).
 * Returns the hit in the surface's local space, or null if parallel / behind.
 */
export function intersectSurfacePlane(ray: Ray, surfaceWorld: mat4): Vec3 | null {
  const inv = mat4.invert(mat4.create(), surfaceWorld);
  if (!inv) return null;
  const m = inv;
  const [x, y, z] = ray.origin;
  const [a, b, c] = ray.dir;
  const o = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  const d = [m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c];
  if (Math.abs(d[2]) < 1e-12) return null;
  const t = -o[2] / d[2];
  if (t < 0) return null;
  return [o[0] + d[0] * t, o[1] + d[1] * t, 0];
}

/** Zoom the view about a canvas pixel so that pixel stays fixed. */
export function zoomViewAt(v: ViewTransform, factor: number, px: number, py: number, s: FrameSize): ViewTransform {
  const zoom = Math.min(64, Math.max(0.05, v.zoom * factor));
  const f = zoom / v.zoom;
  const cx = px - s.canvasW / 2, cy = py - s.canvasH / 2;
  return { ...v, zoom, panX: cx - (cx - v.panX) * f, panY: cy - (cy - v.panY) * f };
}

/** Rotate the view about a canvas pixel. */
export function rotateViewAt(v: ViewTransform, delta: number, px: number, py: number, s: FrameSize): ViewTransform {
  const cx = px - s.canvasW / 2, cy = py - s.canvasH / 2;
  // screen y is down: a CCW rotation on screen is clockwise in y-down coords
  const c = Math.cos(-delta), sn = Math.sin(-delta);
  const dx = v.panX - cx, dy = v.panY - cy;
  return { ...v, rotation: v.rotation + delta, panX: cx + dx * c - dy * sn, panY: cy + dx * sn + dy * c };
}
