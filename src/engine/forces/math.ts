/**
 * Force maths, CPU side (spec "forces"). Forces are stateless DISPLACEMENTS: dp = F(p, t, params).
 * The total offset on a point is the sum over forces, each scaled by falloff, ramp(age) and channel
 * link; Recall scales the sum down, Freeze holds it at its value at the freeze frame. Nothing depends
 * on the previous frame, so any frame evaluates directly.
 *
 * Everything reads the packed record (record.ts), which is exactly what the WGSL particle stage reads
 * (forces.wgsl.ts mirrors this file line for line). Notation: q = full local point (falloff shape,
 * non-uniform scale makes ellipsoids), qr = rigid local point R^T (p - c) (kind maths, world units),
 * S = strength x falloff x timing amount x channel link.
 */
import {
  CPU_ONLY_KINDS, FLOW_KINDS, FORCE_FLOATS, FORCE_KINDS, KIND_ID, R_AX, R_AY, R_AZ, R_C, R_CORE, R_ENABLED, R_FALLOFF,
  R_INV, R_KIND, R_MAXOFF, R_P, R_RADIUS, R_SPACE, R_RISE, R_SHAPE, R_STRENGTH, R_TABLE, R_TIMING, R_DELAY, type ForceKind,
} from './record';
import { curl3, simplex3, vecNoise3 } from './noise';
import type { FieldSource } from './fieldGpu';

export type V3 = [number, number, number];

/** Per-point context. Directions are world space. */
export interface PointInfo {
  /** Normalised arc length on the stroke. */
  u: number;
  /** Seconds since the draw-on head passed this point (large when unknown). */
  age: number;
  tangent: V3;
  normal: V3;
}

/** CPU-only inputs for kinds that need more than the record (fields, other strokes). */
export interface ForceExtra {
  /** World direction at a world point and time (frames), for 'field'. */
  field?: (p: V3, t: number) => V3;
  /** The assets behind `field`, for packing them to the particle stage (fieldGpu.ts). */
  fieldSrc?: FieldSource;
  /** World polyline (xyz...) with cumulative lengths, for lineAttract-to-stroke / followPath / attractShape. */
  path?: { pts: Float64Array; cum: Float64Array; total: number };
  /** Channel link multiplier at this point (1 = none). */
  channel?: (info: PointInfo) => number;
}

export const NO_AGE = 1e6;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

const sat = (x: number) => Math.min(1, Math.max(0, x));
const smooth01 = (x: number) => {
  const t = sat(x);
  return t * t * (3 - 2 * t);
};
const smoothstep = (a: number, b: number, x: number) => smooth01((x - a) / (b - a || 1e-6));

export function kindOf(rec: Float32Array, o: number): ForceKind {
  return FORCE_KINDS[Math.round(rec[o + R_KIND])] ?? 'gravity';
}

/** Point in the force's full local space (inverse world matrix). */
export function toLocal(rec: Float32Array, o: number, p: V3): V3 {
  const m = o + R_INV;
  return [
    rec[m] * p[0] + rec[m + 4] * p[1] + rec[m + 8] * p[2] + rec[m + 12],
    rec[m + 1] * p[0] + rec[m + 5] * p[1] + rec[m + 9] * p[2] + rec[m + 13],
    rec[m + 2] * p[0] + rec[m + 6] * p[1] + rec[m + 10] * p[2] + rec[m + 14],
  ];
}

/** Rigid local point: R^T (p - centre), world units. */
export function toRigid(rec: Float32Array, o: number, p: V3): V3 {
  const d: V3 = [p[0] - rec[o + R_C], p[1] - rec[o + R_C + 1], p[2] - rec[o + R_C + 2]];
  const ax = o + R_AX, ay = o + R_AY, az = o + R_AZ;
  return [
    rec[ax] * d[0] + rec[ax + 1] * d[1] + rec[ax + 2] * d[2],
    rec[ay] * d[0] + rec[ay + 1] * d[1] + rec[ay + 2] * d[2],
    rec[az] * d[0] + rec[az + 1] * d[1] + rec[az + 2] * d[2],
  ];
}

/** Rigid local direction to world: R d. */
export function fromRigid(rec: Float32Array, o: number, d: V3): V3 {
  const ax = o + R_AX, ay = o + R_AY, az = o + R_AZ;
  return [
    rec[ax] * d[0] + rec[ay] * d[1] + rec[az] * d[2],
    rec[ax + 1] * d[0] + rec[ay + 1] * d[1] + rec[az + 1] * d[2],
    rec[ax + 2] * d[0] + rec[ay + 2] * d[1] + rec[az + 2] * d[2],
  ];
}

/** Normalised distance for the falloff shape (sphere, infinite, slab, cylinder, box). */
export function shapeDistance(rec: Float32Array, o: number, q: V3): number {
  const r = Math.max(rec[o + R_RADIUS], 1e-6);
  switch (Math.round(rec[o + R_SHAPE])) {
    case 1: return 0;
    case 2: return Math.abs(q[2]) / r;
    case 3: return Math.hypot(q[0], q[1]) / r;
    case 4: return Math.max(Math.abs(q[0]), Math.abs(q[1]), Math.abs(q[2])) / r;
    default: return Math.hypot(q[0], q[1], q[2]) / r;
  }
}

/** Falloff curve presets over x = 0 (centre) .. 1 (radius): none, linear, smooth, inverse square, shell, custom table. */
export function falloffCurve(rec: Float32Array, o: number, x: number): number {
  if (x > 1) return 0;
  x = Math.max(0, x);
  switch (Math.round(rec[o + R_FALLOFF])) {
    case 0: return 1;
    case 1: return 1 - x;
    case 2: return 1 - smooth01(x);
    case 3: return (1 / (1 + 16 * x * x) - 1 / 17) / (1 - 1 / 17);
    case 4: { const s = Math.sin(Math.PI * x * x); return s * s; }
    default: {
      const f = x * 15;
      const i = Math.min(Math.floor(f), 14);
      const t = f - i;
      return rec[o + R_TABLE + i] * (1 - t) + rec[o + R_TABLE + i + 1] * t;
    }
  }
}

export function falloffAt(rec: Float32Array, o: number, p: V3): number {
  return falloffCurve(rec, o, shapeDistance(rec, o, toLocal(rec, o, p)));
}

/** Timing multiplier: origin 1; after drawn ramp(age) = smoothstep((age - delay) / rise); travel (flow kinds) = seconds travelled. */
export function timingAmount(rec: Float32Array, o: number, age: number): number {
  const mode = Math.round(rec[o + R_TIMING]);
  if (mode === 0) return 1;
  const a = age - rec[o + R_DELAY];
  if (mode === 2 && FLOW_KINDS.has(kindOf(rec, o))) return Math.max(0, a);
  return smooth01(a / Math.max(rec[o + R_RISE], 1e-3));
}

const P = (rec: Float32Array, o: number, i: number) => rec[o + R_P + i];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);

function rotZ(x: number, y: number, a: number): [number, number] {
  const c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

/** Nearest point on a world polyline: [arc position s, point]. */
function nearestOnPath(path: NonNullable<ForceExtra['path']>, p: V3): number {
  const a = path.pts;
  const n = a.length / 3;
  let best = Infinity, bestS = 0;
  for (let i = 0; i < n - 1; i++) {
    const ax = a[i * 3], ay = a[i * 3 + 1], az = a[i * 3 + 2];
    const dx = a[i * 3 + 3] - ax, dy = a[i * 3 + 4] - ay, dz = a[i * 3 + 5] - az;
    const l2 = dx * dx + dy * dy + dz * dz;
    const t = l2 > 0 ? sat(((p[0] - ax) * dx + (p[1] - ay) * dy + (p[2] - az) * dz) / l2) : 0;
    const qx = ax + dx * t - p[0], qy = ay + dy * t - p[1], qz = az + dz * t - p[2];
    const d = qx * qx + qy * qy + qz * qz;
    if (d < best) {
      best = d;
      bestS = path.cum[i] + (path.cum[i + 1] - path.cum[i]) * t;
    }
  }
  return bestS;
}

export function pathPoint(path: NonNullable<ForceExtra['path']>, s: number): V3 {
  const a = path.pts, c = path.cum;
  const n = a.length / 3;
  if (n === 1) return [a[0], a[1], a[2]];
  s = Math.min(Math.max(s, 0), path.total);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (c[mid] <= s) lo = mid;
    else hi = mid;
  }
  const seg = c[hi] - c[lo];
  const t = seg > 0 ? (s - c[lo]) / seg : 0;
  return [a[lo * 3] + (a[hi * 3] - a[lo * 3]) * t, a[lo * 3 + 1] + (a[hi * 3 + 1] - a[lo * 3 + 1]) * t, a[lo * 3 + 2] + (a[hi * 3 + 2] - a[lo * 3 + 2]) * t];
}

/**
 * Displacement of one force at world point p, time t (frames). Recall and Freeze return 0 here
 * (they modulate the sum, see sumForces).
 */
export function evalForce(rec: Float32Array, o: number, p: V3, t: number, fps: number, info: PointInfo, extra?: ForceExtra): V3 {
  if (rec[o + R_ENABLED] < 0.5) return [0, 0, 0];
  const kind = kindOf(rec, o);
  if (kind === 'recall' || kind === 'freeze' || kind === 'lattice' || kind === 'collide' || kind === 'audio') return [0, 0, 0];
  const w = falloffAt(rec, o, p);
  if (w <= 0) return [0, 0, 0];
  const A = timingAmount(rec, o, info.age);
  const chan = extra?.channel ? extra.channel(info) : 1;
  const S = rec[o + R_STRENGTH] * w * A * chan;
  const ts = t / Math.max(fps, 1e-6);
  const travel = Math.round(rec[o + R_TIMING]) === 2;
  const qr = toRigid(rec, o, p);
  let dl: V3 = [0, 0, 0];
  let world: V3 | null = null;

  switch (kind) {
    case 'gravity': {
      const r = len(qr);
      if (r < 1e-6) break;
      let mag = S;
      const power = P(rec, o, 0);
      if (power > 0) {
        const core = Math.max(rec[o + R_CORE], 1e-3);
        mag *= Math.pow(core / Math.max(core, r), power);
      }
      if (P(rec, o, 1) < 0.5 && mag > r) mag = r; // never overshoot the centre
      dl = [(-qr[0] / r) * mag, (-qr[1] / r) * mag, (-qr[2] / r) * mag];
      break;
    }
    case 'swirl':
    case 'tornado': {
      let wz = 1, along = Math.hypot(qr[0], qr[1]) / Math.max(rec[o + R_RADIUS], 1e-6);
      if (kind === 'tornado') {
        const h = Math.max(P(rec, o, 3), 1e-3);
        wz = qr[2] >= 0 && qr[2] <= h ? 1 : 0;
        along = qr[2] / h;
      }
      if (wz === 0) break;
      const rxy = Math.hypot(qr[0], qr[1]);
      const ang = (S * (1 + P(rec, o, 0) * along) + P(rec, o, 2) * ts * w) * DEG * wz;
      const [x, y] = rotZ(qr[0], qr[1], ang);
      dl = [x - qr[0], y - qr[1], 0];
      const inward = P(rec, o, 1);
      if (inward !== 0 && rxy > 1e-6) {
        const pull = Math.min(inward * w * A * wz, rxy);
        dl[0] -= (qr[0] / rxy) * pull;
        dl[1] -= (qr[1] / rxy) * pull;
      }
      break;
    }
    case 'noise':
    case 'drift': {
      const freq = P(rec, o, 0), speed = P(rec, o, 1);
      const isDrift = kind === 'drift';
      const seed = (isDrift ? P(rec, o, 3) : P(rec, o, 5)) >>> 0;
      const oct = isDrift ? 1 : P(rec, o, 2), rough = isDrift ? 0.5 : P(rec, o, 3);
      const simplex = !isDrift && P(rec, o, 4) > 0.5;
      const sh = ts * speed;
      const field = (x: V3): V3 => {
        const a = x[0] * freq + sh * 0.31, b = x[1] * freq + sh * 0.57, c = x[2] * freq + sh * 0.83;
        return simplex ? vecNoise3(a, b, c, seed, oct, rough) : curl3(a, b, c, seed, oct, rough);
      };
      let gate = 1;
      if (isDrift) {
        const fr = P(rec, o, 2);
        gate = smoothstep(fr, fr * 1.5 + 1, len(qr));
      }
      if (travel && !isDrift) {
        const steps = Math.max(1, Math.min(32, Math.round(P(rec, o, 6) || 8)));
        const h = S / steps;
        const x: V3 = [qr[0], qr[1], qr[2]];
        for (let i = 0; i < steps; i++) {
          const v = field(x);
          x[0] += v[0] * h;
          x[1] += v[1] * h;
          x[2] += v[2] * h;
        }
        dl = [x[0] - qr[0], x[1] - qr[1], x[2] - qr[2]];
      } else {
        const n = field(qr);
        dl = [n[0] * S * gate, n[1] * S * gate, n[2] * S * gate];
      }
      break;
    }
    case 'wave': {
      const shape = Math.round(P(rec, o, 4));
      let r: number, radial: V3;
      if (shape === 1) {
        r = Math.hypot(qr[1], qr[2]);
        radial = r > 1e-6 ? [0, qr[1] / r, qr[2] / r] : [0, 1, 0];
      } else if (shape === 2) {
        r = qr[0];
        radial = [1, 0, 0];
      } else {
        r = len(qr);
        radial = r > 1e-6 ? [qr[0] / r, qr[1] / r, qr[2] / r] : [1, 0, 0];
      }
      const lambda = Math.max(P(rec, o, 0), 1e-3);
      let amp = Math.sin(TAU * (r / lambda - ts * P(rec, o, 1)) + P(rec, o, 2) * DEG);
      const pulse = P(rec, o, 5);
      if (pulse > 0) amp *= Math.cos(TAU * pulse * ts);
      const dir = Math.round(P(rec, o, 3));
      if (dir === 1 || dir === 3) {
        const d = dir === 1 ? info.normal : info.tangent;
        world = [d[0] * S * amp, d[1] * S * amp, d[2] * S * amp];
      } else {
        const d: V3 = dir === 2 ? [0, 0, 1] : radial;
        dl = [d[0] * S * amp, d[1] * S * amp, d[2] * S * amp];
      }
      break;
    }
    case 'cymatics': {
      const L = Math.max(P(rec, o, 2), 1e-3);
      const x = qr[0] / L + 0.5, y = qr[1] / L + 0.5;
      if (x < 0 || x > 1 || y < 0 || y > 1) break;
      const n = Math.max(1, P(rec, o, 0)) * Math.PI, m = Math.max(1, P(rec, o, 1)) * Math.PI;
      const phi = Math.sin(n * x) * Math.sin(m * y) + Math.sin(m * x) * Math.sin(n * y);
      const gx = n * Math.cos(n * x) * Math.sin(m * y) + m * Math.cos(m * x) * Math.sin(n * y);
      const gy = m * Math.sin(n * x) * Math.cos(m * y) + n * Math.sin(m * x) * Math.cos(n * y);
      const g2 = gx * gx + gy * gy + 1e-4;
      const sx = (-phi * gx / g2) * L, sy = (-phi * gy / g2) * L; // Newton step to the nodal line
      const l = Math.hypot(sx, sy);
      if (l < 1e-9) break;
      const mag = S >= 0 ? Math.min(l, S) : S;
      dl = [(sx / l) * mag, (sy / l) * mag, 0];
      break;
    }
    case 'torus': {
      const R = P(rec, o, 0);
      const rxy = Math.hypot(qr[0], qr[1]);
      const c: V3 = rxy > 1e-6 ? [(qr[0] / rxy) * R, (qr[1] / rxy) * R, 0] : [R, 0, 0];
      const d: V3 = [c[0] - qr[0], c[1] - qr[1], c[2] - qr[2]];
      const l = len(d);
      if (l > 1e-6) {
        const mag = Math.min(l, S);
        dl = [(d[0] / l) * mag, (d[1] / l) * mag, (d[2] / l) * mag];
      }
      dl[2] += P(rec, o, 1) * w * Math.sin(P(rec, o, 3) * Math.atan2(qr[1], qr[0]) + TAU * P(rec, o, 2) * ts);
      break;
    }
    case 'shell': {
      const r = len(qr);
      if (r < 1e-6) break;
      const dir: V3 = [qr[0] / r, qr[1] / r, qr[2] / r];
      const k = Math.min(Math.max(P(rec, o, 0) - r, -Math.abs(S)), Math.abs(S))
        + P(rec, o, 1) * w * Math.sin(TAU * P(rec, o, 2) * ts + 7 * (dir[0] + 2 * dir[1] + 3 * dir[2]));
      dl = [dir[0] * k, dir[1] * k, dir[2] * k];
      break;
    }
    case 'lineAttract': {
      if (extra?.path) {
        const np = pathPoint(extra.path, nearestOnPath(extra.path, p));
        const d: V3 = [np[0] - p[0], np[1] - p[1], np[2] - p[2]];
        const l = len(d);
        if (l > 1e-6) world = [(d[0] / l) * Math.min(l, S), (d[1] / l) * Math.min(l, S), (d[2] / l) * Math.min(l, S)];
        break;
      }
      const h = P(rec, o, 0) / 2;
      const d: V3 = [Math.min(Math.max(qr[0], -h), h) - qr[0], -qr[1], -qr[2]];
      const l = len(d);
      if (l > 1e-6) dl = [(d[0] / l) * Math.min(l, S), (d[1] / l) * Math.min(l, S), (d[2] / l) * Math.min(l, S)];
      break;
    }
    case 'twistString': {
      const rr = Math.hypot(qr[1], qr[2]);
      if (rr < 1e-6) break;
      const ang = (P(rec, o, 1) * w * A + P(rec, o, 2) * ts * w) * DEG;
      const [y, z] = rotZ(qr[1], qr[2], ang);
      const target = rr + Math.min(Math.max(P(rec, o, 0) - rr, -Math.abs(S)), Math.abs(S));
      dl = [0, (y / rr) * target - qr[1], (z / rr) * target - qr[2]];
      break;
    }
    case 'burst': {
      const tau = (t - P(rec, o, 0)) / Math.max(fps, 1e-6);
      const r = len(qr);
      if (tau < 0 || r < 1e-6) break;
      const k = S * (1 - Math.exp(-Math.max(P(rec, o, 1), 0) * tau)) * Math.exp(-Math.max(P(rec, o, 2), 0) * tau);
      dl = [(qr[0] / r) * k, (qr[1] / r) * k, (qr[2] / r) * k];
      break;
    }
    case 'cone': {
      const r = len(qr);
      if (r < 1e-6) break;
      const c0 = Math.cos(Math.min(Math.max(P(rec, o, 0), 0.1), 179) * DEG);
      const ca = qr[2] / r;
      if (ca <= c0) break;
      const edge = smoothstep(c0, c0 + Math.max(P(rec, o, 1), 1e-3) * (1 - c0), ca);
      dl = [0, 0, S * edge];
      break;
    }
    case 'wind': {
      const g = 1 + P(rec, o, 0) * simplex3(ts * P(rec, o, 1), p[0] * 0.002, p[1] * 0.002, P(rec, o, 2) >>> 0);
      dl = [S * g, 0, 0];
      break;
    }
    case 'bend': {
      const k = (S * DEG) / Math.max(rec[o + R_RADIUS], 1e-6);
      if (Math.abs(k) < 1e-9) break;
      const R = 1 / k, th = k * qr[0];
      dl = [(R - qr[1]) * Math.sin(th) - qr[0], R - (R - qr[1]) * Math.cos(th) - qr[1], 0];
      break;
    }
    case 'twist': {
      const a = (S * DEG * qr[0]) / Math.max(rec[o + R_RADIUS], 1e-6);
      const [y, z] = rotZ(qr[1], qr[2], a);
      dl = [0, y - qr[1], z - qr[2]];
      break;
    }
    case 'taper': {
      const s = S * qr[0] / Math.max(rec[o + R_RADIUS], 1e-6);
      dl = [0, qr[1] * s, qr[2] * s];
      break;
    }
    case 'field': {
      if (!extra?.field) break;
      const steps = Math.max(1, Math.min(32, Math.round(P(rec, o, 0) || 8)));
      const h = S / steps;
      const x: V3 = [p[0], p[1], p[2]];
      for (let i = 0; i < steps; i++) {
        const v = extra.field(x, t);
        x[0] += v[0] * h;
        x[1] += v[1] * h;
        x[2] += v[2] * h;
      }
      world = [x[0] - p[0], x[1] - p[1], x[2] - p[2]];
      break;
    }
    case 'followPath': {
      if (!extra?.path) break;
      const s0 = nearestOnPath(extra.path, p);
      const a = pathPoint(extra.path, s0), b = pathPoint(extra.path, s0 + S);
      world = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      break;
    }
    case 'attractShape': {
      if (!extra?.path) break;
      const target = pathPoint(extra.path, info.u * extra.path.total);
      const k = sat(S);
      world = [(target[0] - p[0]) * k, (target[1] - p[1]) * k, (target[2] - p[2]) * k];
      break;
    }
  }
  let out = world ?? fromRigid(rec, o, dl);
  if (rec[o + R_SPACE] > 0.5) {
    // stroke's surface space: keep the displacement on the surface (drop the normal component)
    const k = dot(out, info.normal);
    out = [out[0] - info.normal[0] * k, out[1] - info.normal[1] * k, out[2] - info.normal[2] * k];
  }
  const maxOff = rec[o + R_MAXOFF];
  if (maxOff > 0) {
    const l = len(out);
    if (l > maxOff) out = [(out[0] / l) * maxOff, (out[1] / l) * maxOff, (out[2] / l) * maxOff];
  }
  return out;
}

export interface ForceSlot {
  rec: Float32Array;
  o: number;
  extra?: ForceExtra;
}

function plainSum(list: readonly ForceSlot[], p: V3, t: number, fps: number, info: PointInfo): V3 {
  const out: V3 = [0, 0, 0];
  for (const f of list) {
    const d = evalForce(f.rec, f.o, p, t, fps, info, f.extra);
    out[0] += d[0];
    out[1] += d[1];
    out[2] += d[2];
  }
  return out;
}

/**
 * Sum of all forces at p: plain sum, then each Freeze holds the sum at its freeze frame inside its
 * region (mix by its falloff), then Recall (strength = keyed 0..1 amount) undoes the rest.
 */
export function sumForces(list: readonly ForceSlot[], p: V3, t: number, fps: number, info: PointInfo): V3 {
  let total = plainSum(list, p, t, fps, info);
  let recall = 0;
  for (const f of list) {
    if (f.rec[f.o + R_ENABLED] < 0.5) continue;
    const k = Math.round(f.rec[f.o + R_KIND]);
    if (k === KIND_ID.freeze) {
      const wz = falloffAt(f.rec, f.o, p) * sat(f.rec[f.o + R_STRENGTH]);
      const tf = P(f.rec, f.o, 0);
      if (wz > 0 && tf < t) {
        const held = plainSum(list, p, tf, fps, { ...info, age: info.age - (t - tf) / Math.max(fps, 1e-6) });
        total = [total[0] + (held[0] - total[0]) * wz, total[1] + (held[1] - total[1]) * wz, total[2] + (held[2] - total[2]) * wz];
      }
    } else if (k === KIND_ID.recall) {
      recall = Math.max(recall, sat(f.rec[f.o + R_STRENGTH] * falloffAt(f.rec, f.o, p)));
    }
  }
  if (recall > 0) total = [total[0] * (1 - recall), total[1] * (1 - recall), total[2] * (1 - recall)];
  return total;
}

/** Apply the displacement `steps` times in a row: D(D(...p)) (echo force iteration). */
export function iterateForces(list: readonly ForceSlot[], p: V3, t: number, fps: number, info: PointInfo, steps: number): V3 {
  let x: V3 = [p[0], p[1], p[2]];
  for (let i = 0; i < steps; i++) {
    const d = sumForces(list, x, t, fps, info);
    x = [x[0] + d[0], x[1] + d[1], x[2] + d[2]];
  }
  return x;
}

export const isCpuOnly = (rec: Float32Array, o: number) => CPU_ONLY_KINDS.has(kindOf(rec, o));
export { FORCE_FLOATS, dot };
