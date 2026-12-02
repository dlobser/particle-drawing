/**
 * Smear capture (pure): from pen samples and the candidate target ink, decide which strokes the
 * smear touches and build the smear stroke (kind "smear") with its channels: radius, strength,
 * load, carriedR/G/B (+ faint width/opacity used only if a Look is assigned later).
 */
import type { Curve1D } from '../../curves/curve1d';
import type { Id, RGBA, Stroke } from '../../core/types';
import { pickupAlongPath } from '../../engine/smear/math';

export interface SmearSettings {
  /** Radius in brush units (frame px in screen width mode); 0 = half the brush width. */
  radius: number;
  strength: number;
  dragLength: number;
  pickup: number;
  runOut: number;
  pinch: number;
  turbulence: number;
  falloff: 'smooth' | 'linear' | 'sharp' | 'flat';
  targets: 'layer' | 'visible' | 'selected';
  affects: 'both' | 'stroke' | 'particles';
  /** Pen pressure drives the radius (and strength a little). */
  pressureRadius: boolean;
  /** Wet brush (normal brush): how much picked-up colour shows (0 = off). */
  wet: number;
  /** Wet brush: light smear along the new line (0 = off). */
  push: number;
  /** Wet brush: reach of the pick-up and push around the new line, in units (0 = half the brush width). */
  wetRadius: number;
}

export const SMEAR_DEFAULTS: SmearSettings = {
  radius: 0, strength: 0.6, dragLength: 120, pickup: 0.3, runOut: 0.004, pinch: 1, turbulence: 0,
  falloff: 'smooth', targets: 'layer', affects: 'both', pressureRadius: true, wet: 0, push: 0, wetRadius: 0,
};

/** One captured pen point: surface-local and world positions, radius (world + local), strength. */
export interface SmearSample {
  local: [number, number, number];
  world: [number, number, number];
  radiusLocal: number;
  radiusWorld: number;
  strength: number;
}

/** Target ink in world space: sample centres, half widths and colours. */
export interface TargetInk {
  id: Id;
  /** xyz per sample (world). */
  pos: ArrayLike<number>;
  halfWidth: ArrayLike<number>;
  /** rgb per sample. */
  color: ArrayLike<number>;
}

export interface CaptureResult {
  targets: Id[];
  carried: Float64Array;
  load: Float64Array;
}

/** Targets touched by the path and the carried colour / load along it. */
export function captureSmear(samples: SmearSample[], inks: TargetInk[], s: Pick<SmearSettings, 'pickup' | 'runOut'>): CaptureResult {
  const touched = new Set<Id>();
  const n = samples.length;
  const found = (i: number): number[] | null => {
    const p = samples[i].world, r = samples[i].radiusWorld;
    let wr = 0, cr = 0, cg = 0, cb = 0;
    for (const ink of inks) {
      const m = Math.floor(ink.pos.length / 3);
      for (let k = 0; k < m; k++) {
        const d = Math.hypot(ink.pos[k * 3] - p[0], ink.pos[k * 3 + 1] - p[1], ink.pos[k * 3 + 2] - p[2]);
        const reach = r + ink.halfWidth[k];
        if (d >= reach) continue;
        touched.add(ink.id);
        const w = 1 - d / reach;
        wr += w;
        cr += ink.color[k * 3] * w;
        cg += ink.color[k * 3 + 1] * w;
        cb += ink.color[k * 3 + 2] * w;
      }
    }
    return wr > 0 ? [cr / wr, cg / wr, cb / wr] : null;
  };
  const step = (i: number) => (i === 0 ? 0 : Math.hypot(
    samples[i].world[0] - samples[i - 1].world[0], samples[i].world[1] - samples[i - 1].world[1], samples[i].world[2] - samples[i - 1].world[2]));
  const { carried, load } = pickupAlongPath(n, step, found, s.pickup, s.runOut);
  // keep the order inks were given in (draw order)
  return { targets: inks.map((k) => k.id).filter((id) => touched.has(id)), carried, load };
}

/** A Curve1D over u from per-sample values (at most maxKeys keys, evenly spaced in u). */
export function channelFrom(values: ArrayLike<number>, u: ArrayLike<number>, maxKeys = 24, digits = 4): Curve1D {
  const n = values.length;
  const keys: [number, number][] = [];
  const m = Math.min(n, maxKeys);
  const q = (v: number) => Math.round(v * 10 ** digits) / 10 ** digits;
  for (let j = 0; j < m; j++) {
    const i = m > 1 ? Math.round((j * (n - 1)) / (m - 1)) : 0;
    const x = q(u[i]);
    if (keys.length && x <= keys[keys.length - 1][0]) continue;
    keys.push([x, q(values[i])]);
  }
  if (keys.length === 1) keys.push([1, keys[0][1]]);
  return { keys };
}

/** Normalised arc length of the local points. */
export function arcU(samples: SmearSample[]): Float64Array {
  const n = samples.length;
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const a = samples[i - 1].local, b = samples[i].local;
    s[i] = s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const L = s[n - 1] || 1;
  return s.map((v) => v / L);
}

/** Polyline Bezier (handles on the anchors) through the local points, decimated to ~minStep. */
export function polylineCurve(samples: SmearSample[], minStep = 2): { points: number[]; count: number } {
  const pts: number[] = [];
  let last: number[] | null = null;
  samples.forEach((s, i) => {
    const p = s.local;
    if (last && i < samples.length - 1 && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < minStep) return;
    pts.push(p[0], p[1], p[2], p[0], p[1], p[2], p[0], p[1], p[2]);
    last = p;
  });
  return { points: pts, count: pts.length / 9 };
}

export function buildSmearStroke(
  base: { id: Id; surface: Id; seed: number; color: RGBA; curve: { points: number[]; count: number } },
  samples: SmearSample[], cap: CaptureResult, s: SmearSettings,
): Stroke {
  const u = arcU(samples);
  const rad = samples.map((p) => p.radiusLocal);
  return {
    id: base.id,
    kind: 'smear',
    surface: base.surface,
    look: '',
    color: base.color,
    seed: base.seed,
    curve: { type: 'bezier', closed: false, count: base.curve.count, points: base.curve.points },
    channels: {
      radius: channelFrom(rad, u),
      strength: channelFrom(samples.map((p) => p.strength), u),
      load: channelFrom(cap.load, u),
      carriedR: channelFrom(Array.from({ length: samples.length }, (_, i) => cap.carried[i * 3]), u),
      carriedG: channelFrom(Array.from({ length: samples.length }, (_, i) => cap.carried[i * 3 + 1]), u),
      carriedB: channelFrom(Array.from({ length: samples.length }, (_, i) => cap.carried[i * 3 + 2]), u),
      width: channelFrom(rad.map((r) => r * 0.5), u),
      opacity: { keys: [[0, 0.25], [1, 0.25]] },
    },
    smear: {
      targets: cap.targets, dragLength: s.dragLength, pinch: s.pinch, turbulence: s.turbulence, falloff: s.falloff,
      affects: s.affects, pickup: s.pickup, runOut: s.runOut,
    },
  };
}
