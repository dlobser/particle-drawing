/**
 * Smear maths (spec "smear", Displacement). Pure, world space. The WGSL in smear.wgsl.ts mirrors
 * `smearPoint` line for line.
 *
 *   w      = falloff(d / radius(s0))
 *   carry  = strength(s0) * w * dragLength * (1 + turbulence * noise)
 *   s1     = min(s0 + carry, head * pathLength)
 *   p'     = path(s1) + offset(p) * lerp(1, pinch, w)     offset kept in the path's side/normal frame
 *   p_out  = lerp(p, p', w * reached(s0, head))           reached = head * pathLength >= s0
 */
export type V3 = [number, number, number];

/** A smear path resampled to points (world space). */
export interface SmearPath {
  n: number;
  /** xyz per point. */
  pos: Float64Array;
  /** Unit side vector per point (right of travel). */
  side: Float64Array;
  /** Unit normal per point (surface normal). */
  normal: Float64Array;
  /** Arc length per point. */
  s: Float64Array;
  radius: Float64Array;
  strength: Float64Array;
  load: Float64Array;
  /** rgb per point. */
  carried: Float64Array;
  length: number;
}

export interface SmearParams {
  dragLength: number;
  pinch: number;
  turbulence: number;
  /** 0 smooth, 1 linear, 2 sharp, 3 flat. */
  falloff: number;
  /** Reveal head of the smear (0..1). */
  head: number;
  seed: number;
}

export const FALLOFF_CODES: Record<string, number> = { smooth: 0, linear: 1, sharp: 2, flat: 3 };

export function falloff(x: number, mode: number): number {
  if (x >= 1) return 0;
  const t = Math.max(0, 1 - x);
  if (mode === 1) return t;
  if (mode === 2) return t * t * t;
  if (mode === 3) return 1;
  return t * t * (3 - 2 * t);
}

export interface Nearest {
  /** Segment index and fraction. */
  i: number;
  f: number;
  s0: number;
  d: number;
}

/** Nearest place on the path polyline to p. */
export function nearestOnPath(path: SmearPath, p: V3): Nearest {
  const P = path.pos;
  let best: Nearest = { i: 0, f: 0, s0: 0, d: Infinity };
  if (path.n === 1) return { i: 0, f: 0, s0: 0, d: Math.hypot(p[0] - P[0], p[1] - P[1], p[2] - P[2]) };
  for (let i = 0; i < path.n - 1; i++) {
    const ax = P[i * 3], ay = P[i * 3 + 1], az = P[i * 3 + 2];
    const bx = P[i * 3 + 3] - ax, by = P[i * 3 + 4] - ay, bz = P[i * 3 + 5] - az;
    const px = p[0] - ax, py = p[1] - ay, pz = p[2] - az;
    const ll = bx * bx + by * by + bz * bz;
    const f = ll > 1e-12 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / ll)) : 0;
    const dx = px - bx * f, dy = py - by * f, dz = pz - bz * f;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < best.d) best = { i, f, s0: path.s[i] + (path.s[i + 1] - path.s[i]) * f, d };
  }
  return best;
}

/** Interpolated per-point attribute at arc length s (clamped). */
export function attrAt(path: SmearPath, arr: Float64Array, stride: number, s: number, out: number[]): number[] {
  const n = path.n;
  let i = 0;
  if (s <= path.s[0] || n === 1) i = 0;
  else if (s >= path.s[n - 1]) i = n - 2;
  else {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (path.s[m] <= s) lo = m;
      else hi = m;
    }
    i = lo;
  }
  const j = Math.min(n - 1, i + 1);
  const span = path.s[j] - path.s[i];
  const f = span > 1e-12 ? Math.min(1, Math.max(0, (s - path.s[i]) / span)) : 0;
  for (let k = 0; k < stride; k++) out[k] = arr[i * stride + k] + (arr[j * stride + k] - arr[i * stride + k]) * f;
  return out;
}

/** Cheap deterministic value noise in [-1, 1] (turbulence). Mirrored in WGSL. */
export function smearNoise(p: V3, seed: number): number {
  const x = p[0] * 0.05, y = p[1] * 0.05, z = p[2] * 0.05;
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 0.0001) * 43758.5453;
  const a = Math.sin(x * 1.7 + seed * 0.37) * Math.cos(y * 1.3 - z * 0.9);
  return Math.max(-1, Math.min(1, a * 0.8 + (v - Math.floor(v) - 0.5) * 0.4));
}

export interface SmearResult {
  p: V3;
  /** Falloff weight (0 when outside the radius or not yet reached). */
  w: number;
  /** Arc length of the nearest place (s0). */
  s0: number;
  /** load * w * reached: how much the carried colour tints this point. */
  tint: number;
}

const tmp3 = [0, 0, 0], tmp1 = [0];

export function smearPoint(path: SmearPath, prm: SmearParams, p: V3): SmearResult {
  const none: SmearResult = { p, w: 0, s0: 0, tint: 0 };
  // negated comparisons: a NaN length / radius / distance (degenerate pen input) leaves the point alone
  if (path.n < 2 || !(path.length > 1e-9) || !isFinite3(p)) return none;
  const near = nearestOnPath(path, p);
  const radius = attrAt(path, path.radius, 1, near.s0, tmp1)[0];
  if (!(radius > 1e-9) || !(near.d < radius)) return none;
  const w = falloff(near.d / radius, prm.falloff);
  const headL = Math.max(0, prm.head) * path.length;
  const reached = headL >= near.s0 ? 1 : 0;
  if (w <= 0 || reached === 0) return { ...none, s0: near.s0 };
  const strength = attrAt(path, path.strength, 1, near.s0, tmp1)[0];
  const turb = prm.turbulence > 0 ? 1 + prm.turbulence * smearNoise(p, prm.seed) : 1;
  const carry = Math.max(0, strength * w * prm.dragLength * turb);
  const s1 = Math.min(near.s0 + carry, headL, path.length);
  // offset in the frame at s0, rebuilt in the frame at s1
  const c0 = attrAt(path, path.pos, 3, near.s0, [0, 0, 0]);
  const side0 = attrAt(path, path.side, 3, near.s0, [0, 0, 0]);
  const nor0 = attrAt(path, path.normal, 3, near.s0, [0, 0, 0]);
  const ox = p[0] - c0[0], oy = p[1] - c0[1], oz = p[2] - c0[2];
  const a = ox * side0[0] + oy * side0[1] + oz * side0[2];
  const b = ox * nor0[0] + oy * nor0[1] + oz * nor0[2];
  const c1 = attrAt(path, path.pos, 3, s1, [0, 0, 0]);
  const side1 = attrAt(path, path.side, 3, s1, [0, 0, 0]);
  const nor1 = attrAt(path, path.normal, 3, s1, tmp3);
  const k = 1 + (prm.pinch - 1) * w;
  const px = c1[0] + (side1[0] * a + nor1[0] * b) * k;
  const py = c1[1] + (side1[1] * a + nor1[1] * b) * k;
  const pz = c1[2] + (side1[2] * a + nor1[2] * b) * k;
  const m = w * reached;
  const load = attrAt(path, path.load, 1, near.s0, tmp1)[0];
  const out: V3 = [p[0] + (px - p[0]) * m, p[1] + (py - p[1]) * m, p[2] + (pz - p[2]) * m];
  // never hand back a non-finite position: that would hide the dot / sample (and the whole stroke's bounds)
  if (!isFinite3(out) || !Number.isFinite(m)) return { ...none, s0: near.s0 };
  const tint = Math.max(0, Math.min(1, load)) * m;
  return { p: out, w: m, s0: near.s0, tint: Number.isFinite(tint) ? tint : 0 };
}

/** All three components finite. */
export function isFinite3(p: ArrayLike<number>): boolean {
  return Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);
}

/** Build a SmearPath from points (+ optional per-point attributes). Side/normal from the surface normal. */
export function makePath(
  pts: ArrayLike<number>,
  attrs: { radius: ArrayLike<number>; strength: ArrayLike<number>; load?: ArrayLike<number>; carried?: ArrayLike<number>; normal?: V3 | ArrayLike<number> },
): SmearPath {
  const n = Math.floor(pts.length / 3);
  const pos = Float64Array.from(pts as ArrayLike<number>).subarray(0, n * 3);
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(pos[i * 3] - pos[i * 3 - 3], pos[i * 3 + 1] - pos[i * 3 - 2], pos[i * 3 + 2] - pos[i * 3 - 1]);
  const normal = new Float64Array(n * 3);
  const side = new Float64Array(n * 3);
  const nIn = attrs.normal;
  for (let i = 0; i < n; i++) {
    const nn: V3 = nIn && nIn.length >= n * 3 ? [nIn[i * 3], nIn[i * 3 + 1], nIn[i * 3 + 2]] : nIn && nIn.length === 3 ? [nIn[0], nIn[1], nIn[2]] : [0, 0, 1];
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let tx = pos[b * 3] - pos[a * 3], ty = pos[b * 3 + 1] - pos[a * 3 + 1], tz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    // side = tangent x normal
    let sx = ty * nn[2] - tz * nn[1], sy = tz * nn[0] - tx * nn[2], sz = tx * nn[1] - ty * nn[0];
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx /= sl; sy /= sl; sz /= sl;
    side[i * 3] = sx; side[i * 3 + 1] = sy; side[i * 3 + 2] = sz;
    // normal re-orthogonalised: side x tangent
    normal[i * 3] = sy * tz - sz * ty; normal[i * 3 + 1] = sz * tx - sx * tz; normal[i * 3 + 2] = sx * ty - sy * tx;
  }
  const fill = (v: ArrayLike<number> | undefined, def: number, stride = 1) => {
    const out = new Float64Array(n * stride);
    for (let i = 0; i < n * stride; i++) out[i] = v && v.length >= n * stride ? v[i] : v && v.length === stride ? v[i % stride] : def;
    return out;
  };
  return {
    n, pos, side, normal, s, length: n ? s[n - 1] : 0,
    radius: fill(attrs.radius, 10), strength: fill(attrs.strength, 0.6), load: fill(attrs.load, 0), carried: fill(attrs.carried, 0, 3),
  };
}

/**
 * Colour pick-up along a path while drawing: carried = lerp(carried, found, pickup) wherever ink is
 * found inside the radius; load refills by the same fraction and decays by runOut per unit travelled.
 * `found(i)` returns the mean colour of target ink within the radius at point i, or null.
 */
export function pickupAlongPath(
  n: number, step: (i: number) => number, found: (i: number) => readonly number[] | null, pickup: number, runOut: number,
  start: readonly number[] = [0, 0, 0], startLoad = 0,
): { carried: Float64Array; load: Float64Array } {
  const carried = new Float64Array(n * 3);
  const load = new Float64Array(n);
  let c = [start[0], start[1], start[2]];
  let l = startLoad;
  for (let i = 0; i < n; i++) {
    l = Math.max(0, l - runOut * step(i));
    const f = found(i);
    if (f) {
      if (l <= 1e-6) c = [f[0], f[1], f[2]];
      else c = [c[0] + (f[0] - c[0]) * pickup, c[1] + (f[1] - c[1]) * pickup, c[2] + (f[2] - c[2]) * pickup];
      l = l + (1 - l) * pickup;
    }
    carried[i * 3] = c[0]; carried[i * 3 + 1] = c[1]; carried[i * 3 + 2] = c[2];
    load[i] = l;
  }
  return { carried, load };
}
