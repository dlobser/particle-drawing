/**
 * Depth effects settings for an evaluated scene (render camera + keyed settings), cached per scene.
 */
import { readParam } from '../../core/properties/resolve';
import type { CameraNode, Layer, Look, Stroke } from '../../core/types';
import type { Curve1D } from '../../curves/curve1d';
import type { EvaluatedScene } from '../evaluate';
import type { DepthLook, DofParams, V3 } from './math';

export interface DepthFrame {
  enabled: boolean;
  mode: 'view' | 'radial' | 'height';
  near: number;
  far: number;
  curve?: Curve1D;
  look: DepthLook;
  cam: { pos: V3; fwd: V3; right: V3; up: V3; proj?: { fy: number; aspect: number; ortho: boolean; orthoH: number } };
  dof: (DofParams & { spread: number; bokeh: number; conserve: boolean; sizeGrowth: number }) | null;
  vignette: number;
  loose: { center: V3; radius: number; edge: number; looseness: number; jitter: number; drift: number } | null;
  /** Anything the CPU (bake stage) pass must apply. */
  cpu: boolean;
  /** Re-bake key: changes when camera or settings change. */
  key: string;
}

const cache = new WeakMap<EvaluatedScene, DepthFrame>();
const S = (scene: EvaluatedScene) => scene.settings as unknown as Record<string, unknown>;
const rp = <T>(scene: EvaluatedScene, p: string): T => readParam<T>(S(scene), 'settings', p);
const num = (scene: EvaluatedScene, p: string) => Number(rp<number>(scene, p) ?? 0);
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export function depthFrame(scene: EvaluatedScene): DepthFrame {
  const hit = cache.get(scene);
  if (hit) return hit;
  const enabled = rp<boolean>(scene, 'depth.enabled') === true;
  const W = scene.camera?.world as ArrayLike<number> | undefined;
  const node = scene.camera?.node as CameraNode | undefined;
  const pos: V3 = W ? [W[12], W[13], W[14]] : [0, 0, 1575];
  const fwd = norm(W ? [-W[8], -W[9], -W[10]] : [0, 0, -1]);
  const right = norm(W ? [W[0], W[1], W[2]] : [1, 0, 0]);
  const up = norm(W ? [W[4], W[5], W[6]] : [0, 1, 0]);
  const settings = scene.settings;
  const sensor = Number((node as unknown as Record<string, unknown> | undefined)?.sensorHeight ?? 24);
  const proj = node ? {
    fy: (2 * Number(node.focalLength || 35)) / sensor, aspect: settings.width / Math.max(1, settings.height),
    ortho: node.projection === 'orthographic', orthoH: Number((node as unknown as Record<string, unknown>).orthoHeight ?? settings.height),
  } : undefined;
  const look: DepthLook = {};
  if (rp<boolean>(scene, 'depth.fog.enabled')) {
    look.fog = { color: rp<number[]>(scene, 'depth.fog.color'), amount: num(scene, 'depth.fog.amount'), curve: rp<Curve1D>(scene, 'depth.fog.curve'), alphaFade: num(scene, 'depth.fog.alphaFade') };
  }
  if (rp<boolean>(scene, 'depth.color.enabled')) {
    look.color = {
      near: rp<number[]>(scene, 'depth.color.near'), far: rp<number[]>(scene, 'depth.color.far'), tint: num(scene, 'depth.color.tint'),
      hue: num(scene, 'depth.color.hue'), saturation: num(scene, 'depth.color.saturation'), brightness: num(scene, 'depth.color.brightness'),
      contrast: num(scene, 'depth.color.contrast'), opacity: num(scene, 'depth.color.opacity'), curve: rp<Curve1D>(scene, 'depth.color.curve'),
    };
  }
  if (Math.abs(num(scene, 'depth.width') - 1) > 1e-6) look.width = { far: num(scene, 'depth.width'), curve: rp<Curve1D>(scene, 'depth.widthCurve') };
  if (Math.abs(num(scene, 'depth.density') - 1) > 1e-6) look.density = { far: num(scene, 'depth.density'), curve: rp<Curve1D>(scene, 'depth.densityCurve') };

  let dof: DepthFrame['dof'] = null;
  if (enabled && rp<boolean>(scene, 'depth.dof.enabled')) {
    let fd = num(scene, 'depth.dof.focusDistance') || Number(node?.focusDistance ?? 0);
    const tgt = String(rp<string>(scene, 'depth.dof.focusTarget') ?? '');
    const tw = tgt ? (scene.worldMatrices.get(tgt) as ArrayLike<number> | undefined) : undefined;
    if (tw) fd = (tw[12] - pos[0]) * fwd[0] + (tw[13] - pos[1]) * fwd[1] + (tw[14] - pos[2]) * fwd[2];
    // Reference distance for "constant in pixels" spread: the camera's distance to the scene origin
    // (the home plane), NOT the focus distance. Tying it to the focus distance made a small focus
    // distance multiply the spread by viewDepth / focusDistance (hundreds of times), which threw
    // every dot off screen.
    const home = Math.hypot(pos[0], pos[1], pos[2]) || 1575;
    if (!(fd > 0)) fd = home;
    dof = {
      focusPoint: [pos[0] + fwd[0] * fd, pos[1] + fwd[1] * fd, pos[2] + fwd[2] * fd], focusNormal: fwd,
      nearRange: num(scene, 'depth.dof.focusRange'), farRange: Math.max(num(scene, 'depth.dof.focusRange') + 1e-3, num(scene, 'depth.dof.falloff')),
      amountFar: num(scene, 'depth.dof.aperture'), amountNear: num(scene, 'depth.dof.nearAperture'),
      maxSpread: num(scene, 'depth.dof.maxSpread'), minJiggle: num(scene, 'depth.dof.minJiggle'), refDistance: home,
      spread: rp<string>(scene, 'depth.dof.spread') === 'disc' ? 1 : 0,
      bokeh: ({ ring: 1, hexagon: 2 } as Record<string, number>)[String(rp<string>(scene, 'depth.dof.bokeh'))] ?? 0,
      conserve: rp<boolean>(scene, 'depth.dof.conserveInk') === true, sizeGrowth: num(scene, 'depth.dof.sizeGrowth'),
    };
  }
  const loose = enabled && rp<boolean>(scene, 'depth.loose.enabled') && num(scene, 'depth.loose.looseness') > 0 ? {
    center: rp<V3>(scene, 'depth.loose.center'), radius: num(scene, 'depth.loose.radius'), edge: num(scene, 'depth.loose.edge'),
    looseness: num(scene, 'depth.loose.looseness'), jitter: num(scene, 'depth.loose.jitter'), drift: num(scene, 'depth.loose.drift'),
  } : null;
  const vignette = enabled ? num(scene, 'depth.vignette') : 0;
  const cpu = enabled && (!!look.fog || !!look.color || !!look.width || !!look.density || vignette > 0 || !!loose || (!!dof && (dof.conserve || dof.sizeGrowth > 0)) || !!dof);
  const f: DepthFrame = {
    enabled, mode: (rp<string>(scene, 'depth.mode') ?? 'view') as DepthFrame['mode'], near: num(scene, 'depth.near'), far: num(scene, 'depth.far'),
    curve: rp<Curve1D>(scene, 'depth.curve'), look, cam: { pos, fwd, right, up, proj }, dof, vignette, loose, cpu, key: '',
  };
  f.key = enabled ? JSON.stringify([f.mode, f.near, f.far, f.curve, look, dof, vignette, loose, W ? Array.from(W).map((v) => +v.toFixed(3)) : 0, proj]) : '';
  cache.set(scene, f);
  return f;
}

export function strokeDepthOn(stroke: Stroke, layer: Layer | undefined, look: Look | undefined): boolean {
  if (stroke.kind === 'smear') return false;
  if (layer && layer.depthFx === false) return false;
  if (look && readParam<boolean>(look as unknown as Record<string, unknown>, 'look', 'depth.enabled') === false) return false;
  return true;
}

export function lookFocus(look: Look | undefined): number {
  return look ? Number(readParam<number>(look as unknown as Record<string, unknown>, 'look', 'depth.focus') ?? 1) : 1;
}

/** Distance used by the ramp for a world point. */
export function rampDistance(f: DepthFrame, p: readonly number[]): number {
  const c = f.cam;
  if (f.mode === 'height') return p[1];
  const rel = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
  return f.mode === 'radial' ? Math.hypot(rel[0], rel[1], rel[2]) : rel[0] * c.fwd[0] + rel[1] * c.fwd[1] + rel[2] * c.fwd[2];
}

/** Normalised frame coordinates (-1..1 inside the frame) of a world point, or null behind the camera. */
export function frameNdc(f: DepthFrame, p: readonly number[]): [number, number] | null {
  const c = f.cam;
  const rel = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
  const z = rel[0] * c.fwd[0] + rel[1] * c.fwd[1] + rel[2] * c.fwd[2];
  const x = rel[0] * c.right[0] + rel[1] * c.right[1] + rel[2] * c.right[2];
  const y = rel[0] * c.up[0] + rel[1] * c.up[1] + rel[2] * c.up[2];
  const pr = c.proj;
  if (!pr) return null;
  if (pr.ortho) return [(2 * x) / (pr.orthoH * pr.aspect), (2 * y) / pr.orthoH];
  if (z <= 1e-6) return null;
  return [(x / z) * (pr.fy / pr.aspect), (y / z) * pr.fy];
}
