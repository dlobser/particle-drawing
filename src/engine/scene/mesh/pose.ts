/**
 * Evaluate a MeshModel at a time: node animation (TRS + morph weights), morph targets, linear blend
 * skinning, all on the CPU, flattened into mesh-local space ((file space - center) * unitScale).
 * Pure: the same (model, clip, time) always gives the same pose.
 */
import type { AnimChannel, MeshModel, MeshPose } from './types';

export interface PoseOptions {
  center: readonly number[];
  unitScale: number;
  /** Animation clip index (-1 or out of range = rest pose). */
  clip: number;
  /** Seconds into the clip (already offset / speed / loop mapped). */
  time: number;
}

type M = Float64Array;

function compose(t: readonly number[], q: readonly number[], s: readonly number[]): M {
  const [x, y, z, w] = q;
  const l = Math.hypot(x, y, z, w) || 1;
  const qx = x / l, qy = y / l, qz = z / l, qw = w / l;
  const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
  const m = new Float64Array(16);
  m[0] = (1 - 2 * (yy + zz)) * s[0];
  m[1] = 2 * (xy + wz) * s[0];
  m[2] = 2 * (xz - wy) * s[0];
  m[4] = 2 * (xy - wz) * s[1];
  m[5] = (1 - 2 * (xx + zz)) * s[1];
  m[6] = 2 * (yz + wx) * s[1];
  m[8] = 2 * (xz + wy) * s[2];
  m[9] = 2 * (yz - wx) * s[2];
  m[10] = (1 - 2 * (xx + yy)) * s[2];
  m[12] = t[0];
  m[13] = t[1];
  m[14] = t[2];
  m[15] = 1;
  return m;
}

export function mul(a: ArrayLike<number>, b: ArrayLike<number>): M {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}

function findKey(times: Float32Array, t: number): number {
  let lo = 0, hi = times.length - 1;
  if (t <= times[0]) return 0;
  if (t >= times[hi]) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Sample a channel at time t (seconds) into out (width numbers). */
export function sampleChannel(ch: AnimChannel, t: number, out: number[]): void {
  const w = ch.width, n = ch.times.length;
  const cubic = ch.interp === 'CUBICSPLINE';
  const valAt = (k: number, c: number) => (cubic ? ch.values[(k * 3 + 1) * w + c] : ch.values[k * w + c]);
  if (n === 0) return;
  const k = findKey(ch.times, t);
  if (n === 1 || t <= ch.times[0] || k >= n - 1) {
    const kk = t <= ch.times[0] ? 0 : Math.min(k, n - 1);
    for (let c = 0; c < w; c++) out[c] = valAt(kk, c);
    return;
  }
  const t0 = ch.times[k], t1 = ch.times[k + 1];
  const dt = t1 - t0;
  const u = dt > 0 ? (t - t0) / dt : 0;
  if (ch.interp === 'STEP') {
    for (let c = 0; c < w; c++) out[c] = valAt(k, c);
    return;
  }
  if (cubic) {
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    for (let c = 0; c < w; c++) {
      const p0 = ch.values[(k * 3 + 1) * w + c], m0 = ch.values[(k * 3 + 2) * w + c] * dt;
      const p1 = ch.values[((k + 1) * 3 + 1) * w + c], m1 = ch.values[((k + 1) * 3) * w + c] * dt;
      out[c] = h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
    }
    if (ch.path === 'rotation') normalizeQ(out);
    return;
  }
  if (ch.path === 'rotation') {
    slerp(ch.values, k * 4, (k + 1) * 4, u, out);
    return;
  }
  for (let c = 0; c < w; c++) out[c] = ch.values[k * w + c] * (1 - u) + ch.values[(k + 1) * w + c] * u;
}

function normalizeQ(q: number[]) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  for (let i = 0; i < 4; i++) q[i] /= l;
}

function slerp(v: ArrayLike<number>, a: number, b: number, u: number, out: number[]) {
  let bx = v[b], by = v[b + 1], bz = v[b + 2], bw = v[b + 3];
  const ax = v[a], ay = v[a + 1], az = v[a + 2], aw = v[a + 3];
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) {
    d = -d;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let s0: number, s1: number;
  if (d > 0.9995) {
    s0 = 1 - u;
    s1 = u;
  } else {
    const th = Math.acos(Math.min(1, d));
    const sn = Math.sin(th);
    s0 = Math.sin((1 - u) * th) / sn;
    s1 = Math.sin(u * th) / sn;
  }
  out[0] = ax * s0 + bx * s1;
  out[1] = ay * s0 + by * s1;
  out[2] = az * s0 + bz * s1;
  out[3] = aw * s0 + bw * s1;
  normalizeQ(out);
}

/** World matrices of every file node at time t of a clip (rest when clip < 0). */
export function nodeWorlds(model: MeshModel, clip: number, time: number): { worlds: M[]; weights: (number[] | undefined)[] } {
  const N = model.nodes.length;
  const t = model.nodes.map((n) => [...n.t]);
  const r = model.nodes.map((n) => [...n.r]);
  const s = model.nodes.map((n) => [...n.s]);
  const weights = model.nodes.map((n) => (n.weights ? [...n.weights] : undefined));
  const c = model.clips[clip];
  const animatedTRS = new Set<number>();
  if (c) {
    for (const ch of c.channels) {
      if (ch.node < 0 || ch.node >= N) continue;
      if (ch.path === 'weights') {
        const w: number[] = new Array(ch.width).fill(0);
        sampleChannel(ch, time, w);
        weights[ch.node] = w;
      } else {
        const target = ch.path === 'translation' ? t[ch.node] : ch.path === 'rotation' ? r[ch.node] : s[ch.node];
        sampleChannel(ch, time, target);
        animatedTRS.add(ch.node);
      }
    }
  }
  const local = model.nodes.map((n, i) => (n.matrix && !animatedTRS.has(i) ? n.matrix : compose(t[i], r[i], s[i])));
  const worlds: M[] = new Array(N);
  const get = (i: number, depth = 0): M => {
    if (worlds[i]) return worlds[i];
    const p = model.nodes[i].parent;
    worlds[i] = p >= 0 && depth < 256 ? mul(get(p, depth + 1), local[i]) : local[i];
    return worlds[i];
  };
  for (let i = 0; i < N; i++) get(i);
  return { worlds, weights };
}

/** Pose of the whole model in mesh-local space. */
export function evaluatePose(model: MeshModel, o: PoseOptions): MeshPose {
  const clip = o.clip >= 0 && o.clip < model.clips.length ? o.clip : -1;
  const { worlds, weights } = nodeWorlds(model, clip, o.time);
  const V = model.vertexCount;
  const positions = new Float32Array(V * 3);
  const normals = new Float32Array(V * 3);
  const k = o.unitScale, cx = o.center[0] ?? 0, cy = o.center[1] ?? 0, cz = o.center[2] ?? 0;
  for (const part of model.parts) {
    const n = part.vertexCount;
    // morph targets
    let bp = part.basePos, bn = part.baseNrm;
    const w = weights[part.node];
    if (w && part.morphPos.length) {
      bp = Float32Array.from(part.basePos);
      bn = Float32Array.from(part.baseNrm);
      for (let m = 0; m < part.morphPos.length; m++) {
        const wm = w[m] ?? 0;
        if (!wm) continue;
        const dp = part.morphPos[m], dn = part.morphNrm[m];
        for (let i = 0; i < n * 3; i++) bp[i] += wm * dp[i];
        if (dn) for (let i = 0; i < n * 3; i++) bn[i] += wm * dn[i];
      }
    }
    const out = part.vertexStart * 3;
    if (part.skin >= 0 && part.joints && part.weights && model.skins[part.skin]) {
      const sk = model.skins[part.skin];
      const jm: M[] = sk.joints.map((j, ji) => mul(worlds[j] ?? IDENT, sk.inverseBind.subarray(ji * 16, ji * 16 + 16)));
      const m = new Float64Array(16);
      for (let i = 0; i < n; i++) {
        m.fill(0);
        let wsum = 0;
        for (let q = 0; q < 4; q++) {
          const wq = part.weights[i * 4 + q];
          if (!wq) continue;
          const J = jm[part.joints[i * 4 + q]];
          if (!J) continue;
          wsum += wq;
          for (let e = 0; e < 16; e++) m[e] += wq * J[e];
        }
        if (wsum < 1e-8) m.set(IDENT);
        else if (Math.abs(wsum - 1) > 1e-4) for (let e = 0; e < 16; e++) m[e] /= wsum;
        writeVertex(m, bp, bn, i, positions, normals, out + i * 3, k, cx, cy, cz, true);
      }
    } else {
      const W = worlds[part.node] ?? IDENT;
      const N3 = normalMatrix(W);
      for (let i = 0; i < n; i++) writeVertex(W, bp, bn, i, positions, normals, out + i * 3, k, cx, cy, cz, false, N3);
    }
  }
  return { positions, normals };
}

const IDENT = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function normalMatrix(m: ArrayLike<number>): Float64Array {
  // inverse transpose of the upper 3x3 (cofactor matrix; the scale of the result does not matter)
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  return new Float64Array([e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d]);
}

function writeVertex(
  m: ArrayLike<number>, bp: Float32Array, bn: Float32Array, i: number, P: Float32Array, Nn: Float32Array, o: number,
  k: number, cx: number, cy: number, cz: number, skinned: boolean, n3?: Float64Array,
) {
  const x = bp[i * 3], y = bp[i * 3 + 1], z = bp[i * 3 + 2];
  P[o] = (m[0] * x + m[4] * y + m[8] * z + m[12] - cx) * k;
  P[o + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13] - cy) * k;
  P[o + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14] - cz) * k;
  const nx = bn[i * 3], ny = bn[i * 3 + 1], nz = bn[i * 3 + 2];
  let ox: number, oy: number, oz: number;
  if (skinned || !n3) {
    ox = m[0] * nx + m[4] * ny + m[8] * nz;
    oy = m[1] * nx + m[5] * ny + m[9] * nz;
    oz = m[2] * nx + m[6] * ny + m[10] * nz;
  } else {
    // n3 is the cofactor matrix stored column-major
    ox = n3[0] * nx + n3[3] * ny + n3[6] * nz;
    oy = n3[1] * nx + n3[4] * ny + n3[7] * nz;
    oz = n3[2] * nx + n3[5] * ny + n3[8] * nz;
  }
  const l = Math.hypot(ox, oy, oz) || 1;
  Nn[o] = ox / l;
  Nn[o + 1] = oy / l;
  Nn[o + 2] = oz / l;
}

/** Axis-aligned bounds of positions (min xyz, max xyz). */
export function boundsOf(p: ArrayLike<number>): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < p.length; i += 3) {
    for (let c = 0; c < 3; c++) {
      const v = p[i + c];
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
  }
  return { min, max };
}

/** Animation settings on the node -> clip seconds. */
export interface MeshAnimSettings {
  clip: number;
  /** Frames: the clip starts at this project frame. */
  offset: number;
  speed: number;
  loop: 'loop' | 'once' | 'pingpong';
}

export function clipTime(frame: number, fps: number, duration: number, a: MeshAnimSettings): number {
  const t = ((frame - a.offset) / Math.max(1e-6, fps)) * a.speed;
  if (!(duration > 0)) return 0;
  if (a.loop === 'once') return Math.max(0, Math.min(duration, t));
  if (a.loop === 'pingpong') {
    const p = ((t % (2 * duration)) + 2 * duration) % (2 * duration);
    return p <= duration ? p : 2 * duration - p;
  }
  return ((t % duration) + duration) % duration;
}
