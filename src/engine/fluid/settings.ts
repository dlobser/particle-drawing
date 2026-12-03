/**
 * Fluid node settings and domain geometry. The domain is a rectangle on the node's `surface`
 * (surface-local, centred at `center`, `size` units), divided into square cells: `gw x gh` with
 * gw or gh = resolution along the longer side. Grid coordinates: gx in [0, gw], cell i centred at i + 0.5.
 */
import { mat4 } from 'gl-matrix';
import { readParam } from '../../core/properties/resolve';
import type { Id, PDDocument, SceneNode } from '../../core/types';

export type Boundary = 'closed' | 'open' | 'wrap';

export interface FluidSettings {
  enabled: boolean;
  target: 'strokes' | 'particles' | 'both';
  strength: number;
  strokeMul: number;
  particleMul: number;
  particleSpread: number;
  particleDiffuse: number;
  falloff: 'none' | 'linear' | 'smooth';
  falloffWidth: number;
  timing: 'origin' | 'afterDrawn';
  carryMarked: boolean;
  resolution: number;
  viscosity: number;
  vorticity: number;
  damping: number;
  pressureIters: number;
  macCormack: boolean;
  boundary: Boundary;
  emitterStrength: number;
  buoyancy: number;
  gravityAngle: number;
  forceInput: number;
  substeps: number;
  timeScale: number;
  startFrame: number;
  endFrame: number;
  preRoll: number;
  cacheResolution: number;
  frameStep: number;
  particleResolution: number;
}

const rd = <T>(n: SceneNode, path: string) => readParam<T>(n as Record<string, unknown>, 'node:fluid', path);
const num = (n: SceneNode, path: string) => Number(rd(n, path)) || 0;
const int = (n: SceneNode, path: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(num(n, path))));

export function fluidSettings(n: SceneNode, doc?: PDDocument): FluidSettings {
  const frames = doc?.settings.frames ?? 240;
  const end = Math.round(num(n, 'endFrame'));
  return {
    enabled: rd(n, 'enabled') !== false,
    target: (String(rd(n, 'target') ?? 'both') as FluidSettings['target']),
    strength: num(n, 'strength'),
    strokeMul: num(n, 'strokeMul'),
    particleMul: num(n, 'particleMul'),
    particleSpread: Math.max(0, Math.min(1, num(n, 'particleSpread'))),
    particleDiffuse: Math.max(0, num(n, 'particleDiffuse')),
    falloff: (String(rd(n, 'falloff') ?? 'smooth') as FluidSettings['falloff']),
    falloffWidth: Math.max(0, Math.min(0.5, num(n, 'falloffWidth'))),
    timing: rd(n, 'timing') === 'origin' ? 'origin' : 'afterDrawn',
    carryMarked: rd(n, 'carryMarked') === true,
    resolution: int(n, 'resolution', 16, 1024),
    viscosity: Math.max(0, num(n, 'viscosity')),
    vorticity: Math.max(0, num(n, 'vorticity')),
    damping: Math.max(0, num(n, 'damping')),
    pressureIters: int(n, 'pressureIters', 1, 400),
    macCormack: rd(n, 'advection') === 'macCormack',
    boundary: (['closed', 'open', 'wrap'].includes(String(rd(n, 'boundary'))) ? String(rd(n, 'boundary')) : 'closed') as Boundary,
    emitterStrength: num(n, 'emitterStrength'),
    buoyancy: num(n, 'buoyancy'),
    gravityAngle: num(n, 'gravityAngle'),
    forceInput: Math.max(0, num(n, 'forceInput')),
    substeps: int(n, 'substeps', 1, 16),
    timeScale: Math.max(0, num(n, 'timeScale')),
    startFrame: Math.round(num(n, 'startFrame')),
    endFrame: end < 0 ? Math.max(0, frames - 1) : end,
    preRoll: int(n, 'preRoll', 0, 1000),
    cacheResolution: int(n, 'cacheResolution', 0, 1024),
    frameStep: int(n, 'frameStep', 1, 8),
    particleResolution: int(n, 'particleResolution', 16, 128),
  };
}

export interface Domain {
  surface: Id;
  center: [number, number];
  size: [number, number];
}

export function fluidDomain(n: SceneNode): Domain {
  const c = (n.center as number[] | undefined) ?? [0, 0];
  const s = (n.size as number[] | undefined) ?? [1920, 1080];
  return { surface: String(n.surface ?? ''), center: [Number(c[0]) || 0, Number(c[1]) || 0], size: [Math.max(1, Number(s[0]) || 1), Math.max(1, Number(s[1]) || 1)] };
}

/** Grid size for a resolution along the longer side (square cells). */
export function gridDims(size: [number, number], res: number): [number, number] {
  const r = Math.max(4, Math.round(res));
  if (size[0] >= size[1]) return [r, Math.max(4, Math.round((r * size[1]) / size[0]))];
  return [Math.max(4, Math.round((r * size[0]) / size[1])), r];
}

/** Surface-local -> grid coords (cells, 0..gw). */
export function localToCell(d: Domain, gw: number, gh: number, x: number, y: number): [number, number] {
  return [((x - d.center[0]) / d.size[0] + 0.5) * gw, ((y - d.center[1]) / d.size[1] + 0.5) * gh];
}
export function cellToLocal(d: Domain, gw: number, gh: number, gx: number, gy: number): [number, number] {
  return [(gx / gw - 0.5) * d.size[0] + d.center[0], (gy / gh - 0.5) * d.size[1] + d.center[1]];
}

/** Domain world matrix (surface world x translate(center)): domain-local xy plane = the surface plane. */
export function domainWorld(surfaceWorld: ArrayLike<number> | undefined, d: Domain): mat4 {
  const base = surfaceWorld ? mat4.clone(surfaceWorld as mat4) : mat4.create();
  return mat4.translate(mat4.create(), base, [d.center[0], d.center[1], 0]);
}

/** Edge falloff weight at normalised domain position (0..1 each axis). */
export function edgeWeight(s: Pick<FluidSettings, 'falloff' | 'falloffWidth'>, ux: number, uy: number): number {
  if (ux < 0 || uy < 0 || ux > 1 || uy > 1) return 0;
  if (s.falloff === 'none' || s.falloffWidth <= 0) return 1;
  const e = Math.min(ux, uy, 1 - ux, 1 - uy) / s.falloffWidth;
  const t = Math.min(1, Math.max(0, e));
  return s.falloff === 'linear' ? t : t * t * (3 - 2 * t);
}
