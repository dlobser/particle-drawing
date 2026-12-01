/**
 * Depth effects maths (spec "depth"), pure. Used per baked sample (CPU) and mirrored per dot in
 * WGSL for the particle depth of field (dof.wgsl.ts).
 *
 * Depth of field, the Dark project's formula:
 *   dist       = abs(dot(P - focusPoint, focusNormal))
 *   dofT       = max(0, (dist - nearRange) / (farRange - nearRange))     // not clamped above 1
 *   falloff    = lerp(minJiggle, 1, saturate(dofT)^2) + max(0, dofT - 1)
 *   pixelScale = viewDepth / refDistance
 *   amp        = min(amount * falloff, maxSpread)
 *   P_out      = P + noise3(seed, phase) * amp * pixelScale
 * Artist names: Aperture = amount, Focus range = nearRange, Falloff = farRange.
 */
import { evaluateCurve1D, type Curve1D } from '../../curves/curve1d';
import { applyHsv, hsvToRgb, rgbToHsv } from '../bake/color';

export type V3 = [number, number, number];

export interface DofParams {
  focusPoint: V3;
  focusNormal: V3;
  nearRange: number;
  farRange: number;
  amountFar: number;
  amountNear: number;
  maxSpread: number;
  minJiggle: number;
  refDistance: number;
}

const sat = (x: number) => Math.max(0, Math.min(1, x));
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function dofT(dist: number, nearRange: number, farRange: number): number {
  return Math.max(0, (dist - nearRange) / Math.max(1e-6, farRange - nearRange));
}

export function dofFalloff(t: number, minJiggle: number): number {
  const s = sat(t);
  return minJiggle + (1 - minJiggle) * s * s + Math.max(0, t - 1);
}

/** Spread amplitude in world units at point P (before the noise direction). */
export function dofAmplitude(P: readonly number[], d: DofParams, viewDepth: number, multiplier = 1): { amp: number; falloff: number; near: boolean } {
  const rel: V3 = [P[0] - d.focusPoint[0], P[1] - d.focusPoint[1], P[2] - d.focusPoint[2]];
  const signed = dot(rel, d.focusNormal);
  const dist = Math.abs(signed);
  const falloff = dofFalloff(dofT(dist, d.nearRange, d.farRange), d.minJiggle);
  const near = signed < 0;
  const amount = (near ? d.amountNear : d.amountFar) * multiplier;
  const amp = Math.min(amount * falloff, d.maxSpread);
  const pixelScale = Math.max(0, viewDepth) / Math.max(1e-6, d.refDistance);
  return { amp: amp * pixelScale, falloff, near };
}

/** Depth ramp: distance between near and far mapped to 0..1 through a curve. */
export function depthRamp(dist: number, near: number, far: number, curve?: Curve1D): number {
  const t = sat((dist - near) / Math.max(1e-6, far - near));
  return curve && curve.keys?.length ? sat(evaluateCurve1D(curve, t)) : t;
}

export interface DepthLook {
  fog?: { color: readonly number[]; amount: number; curve?: Curve1D; alphaFade: number };
  color?: {
    near: readonly number[]; far: readonly number[]; tint: number; hue: number; saturation: number; brightness: number;
    contrast: number; opacity: number; curve?: Curve1D;
  };
  width?: { far: number; curve?: Curve1D };
  density?: { far: number; curve?: Curve1D };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const curveAt = (c: Curve1D | undefined, z: number) => (c && c.keys?.length ? evaluateCurve1D(c, z) : z);

/** Apply fog / depth colour / width / density for ramp value z to one sample (in place). */
export function shadeSample(z: number, L: DepthLook, s: { rgb: number[]; opacity: number; width: number; density: number }): void {
  if (L.color) {
    const c = L.color;
    const k = sat(curveAt(c.curve, z));
    const tint = [lerp(c.near[0], c.far[0], z), lerp(c.near[1], c.far[1], z), lerp(c.near[2], c.far[2], z)];
    for (let i = 0; i < 3; i++) s.rgb[i] = lerp(s.rgb[i], s.rgb[i] * tint[i], c.tint);
    const hsvShift = applyHsv(s.rgb, c.hue * k, lerp(1, c.saturation, k), lerp(1, c.brightness, k));
    const con = lerp(1, c.contrast, k);
    for (let i = 0; i < 3; i++) s.rgb[i] = Math.max(0, (hsvShift[i] - 0.5) * con + 0.5);
    s.opacity *= lerp(1, c.opacity, k);
  }
  if (L.fog) {
    const f = sat(L.fog.amount * curveAt(L.fog.curve, z));
    for (let i = 0; i < 3; i++) s.rgb[i] = lerp(s.rgb[i], L.fog.color[i], f);
    if (L.fog.alphaFade > 0) s.opacity *= 1 - sat(L.fog.alphaFade * curveAt(L.fog.curve, z));
  }
  if (L.width) s.width *= Math.max(0, lerp(1, L.width.far, curveAt(L.width.curve, z)));
  if (L.density) s.density *= Math.max(0, lerp(1, L.density.far, curveAt(L.density.curve, z)));
}

/** Vignette: r = 0 centre .. 1 frame corner; returns 0..1 strength. */
export function vignetteAt(ndcX: number, ndcY: number, amount: number): number {
  const r = Math.min(1, Math.hypot(ndcX, ndcY) / Math.SQRT2);
  const e = sat((r - 0.35) / 0.65);
  return amount * e * e * (3 - 2 * e);
}

/** Focus sphere: 0 inside radius, eases to 1 over `edge` outside, x looseness. */
export function loosenessAt(p: readonly number[], center: readonly number[], radius: number, edge: number, looseness: number): number {
  const d = Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2]);
  const t = sat((d - radius) / Math.max(1e-6, edge));
  return looseness * t * t * (3 - 2 * t);
}

/** Smooth divergence-free-ish drift field (curl of a sin potential), unit-scale output. */
export function curlDrift(p: readonly number[], seed: number): V3 {
  const f = 0.004, a = seed * 0.013;
  const x = p[0] * f + a, y = p[1] * f - a, z = p[2] * f;
  // potential psi = sin(x) cos(y) + sin(y + z) ; curl in xy plus a small z term
  return [
    -Math.sin(x) * Math.sin(y) + Math.cos(y + z),
    -Math.cos(x) * Math.cos(y),
    0.5 * Math.sin(x + y) * Math.cos(z),
  ];
}

export { hsvToRgb, rgbToHsv };
