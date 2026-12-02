/**
 * Stroke correspondence for tweens and morphs: which point of stroke B goes with parameter u of stroke A.
 *
 * Both strokes are read by normalised arc length u (0..1). A correspondence is a monotone piecewise
 * linear map u_A -> u_B (`ParamMap`). Open strokes: identity or reversed (1 - u), auto-detected by
 * comparing the shapes with their centroids removed (so a moved shape still matches its own direction).
 * Closed strokes: the best cyclic start offset in both directions. "Match corners" then pins sharp
 * corners of A to the corresponding corners of B (piecewise linear between them) so corners do not
 * slide along the outline while the shape changes.
 */
import { findCorners } from './fit';
import type { Vec3 } from './vec3';

/** Monotone piecewise-linear map. xs ascending; ys monotone (may leave 0..1 for closed curves: wrap). */
export interface ParamMap {
  xs: number[];
  ys: number[];
  closed: boolean;
}

export const IDENTITY_MAP: ParamMap = { xs: [0, 1], ys: [0, 1], closed: false };

const mod1 = (x: number) => x - Math.floor(x);

export function evalMap(m: ParamMap, x: number): number {
  const { xs, ys } = m;
  if (m.closed) x = xs[0] + mod1(x - xs[0]);
  else x = Math.min(xs[xs.length - 1], Math.max(xs[0], x));
  let lo = 0, hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid; else hi = mid;
  }
  const dx = xs[hi] - xs[lo];
  const f = dx > 0 ? (x - xs[lo]) / dx : 0;
  const y = ys[lo] + (ys[hi] - ys[lo]) * f;
  return m.closed ? mod1(y) : Math.min(1, Math.max(0, y));
}

export function invertMap(m: ParamMap): ParamMap {
  let xs = m.ys.slice(), ys = m.xs.slice();
  if (xs[0] > xs[xs.length - 1]) {
    xs = xs.reverse();
    ys = ys.reverse();
  }
  return { xs, ys, closed: m.closed };
}

/** m2(m1(x)) sampled on the union of breakpoints (exact for piecewise linear). */
export function composeMaps(m1: ParamMap, m2: ParamMap): ParamMap {
  if (isIdentity(m1)) return m2;
  if (isIdentity(m2)) return m1;
  const n = 65;
  const xs: number[] = [], ys: number[] = [];
  let prev: number | undefined;
  for (let i = 0; i < n; i++) {
    const x = m1.xs[0] + ((m1.xs[m1.xs.length - 1] - m1.xs[0]) * i) / (n - 1);
    let y = evalMap(m2, evalMap(m1, x));
    if (prev !== undefined && (m1.closed || m2.closed)) {
      // keep the composed map continuous (unwrap)
      while (y - prev > 0.5) y -= 1;
      while (y - prev < -0.5) y += 1;
    }
    xs.push(x);
    ys.push(y);
    prev = y;
  }
  return { xs, ys, closed: m1.closed || m2.closed };
}

export const isIdentity = (m: ParamMap) => !m.closed && m.xs.length === 2 && m.xs[0] === 0 && m.xs[1] === 1 && m.ys[0] === 0 && m.ys[1] === 1;

/** A sampled shape: `count` points evenly spaced by arc length (closed: the last equals the first). */
export interface ShapeSamples {
  pts: Vec3[];
  closed: boolean;
  length: number;
}

function centroid(pts: readonly Vec3[]): Vec3 {
  const c: Vec3 = [0, 0, 0];
  for (const p of pts) {
    c[0] += p[0];
    c[1] += p[1];
    c[2] += p[2];
  }
  const n = Math.max(1, pts.length);
  return [c[0] / n, c[1] / n, c[2] / n];
}

/** Point at normalised arc length u of an evenly sampled shape (linear between samples). */
export function shapeAt(s: ShapeSamples, u: number): Vec3 {
  const n = s.pts.length;
  if (n === 1) return s.pts[0];
  const x = Math.min(1, Math.max(0, u)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  const f = x - i;
  const a = s.pts[i], b = s.pts[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** Mean squared distance between A(u) and B(map(u)) after removing both centroids. */
export function matchCost(a: ShapeSamples, b: ShapeSamples, map: ParamMap, n = 48): number {
  const ca = centroid(a.pts), cb = centroid(b.pts);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const u = a.closed ? i / n : i / (n - 1);
    const p = shapeAt(a, u), q = shapeAt(b, evalMap(map, u));
    sum += (p[0] - ca[0] - q[0] + cb[0]) ** 2 + (p[1] - ca[1] - q[1] + cb[1]) ** 2 + (p[2] - ca[2] - q[2] + cb[2]) ** 2;
  }
  return sum / n;
}

export interface MatchOptions {
  /** undefined = auto-detect; true / false force the direction of B. */
  reverse?: boolean;
  /** Pin corners (default true). */
  matchCorners?: boolean;
  /** Turning angle (degrees) above which a point is a corner (default 50). */
  cornerAngle?: number;
}

export interface MatchResult {
  map: ParamMap;
  reversed: boolean;
  /** Closed strokes: start offset of B (0..1). */
  offset: number;
  corners: number;
}

/** Correspondence u_A -> u_B between two sampled shapes. */
export function matchShapes(a: ShapeSamples, b: ShapeSamples, o: MatchOptions = {}): MatchResult {
  const closed = a.closed && b.closed;
  const dirs = o.reverse === undefined ? [false, true] : [o.reverse];
  let best: { map: ParamMap; cost: number; reversed: boolean; offset: number } | null = null;
  if (closed) {
    const steps = 64;
    for (const rev of dirs) {
      for (let k = 0; k < steps; k++) {
        const off = k / steps;
        const map: ParamMap = { xs: [0, 1], ys: rev ? [off, off - 1] : [off, off + 1], closed: true };
        const cost = matchCost(a, b, map, 32);
        if (!best || cost < best.cost - 1e-12) best = { map, cost, reversed: rev, offset: off };
      }
    }
    // refine the offset around the best coarse step
    if (best) {
      const rev = best.reversed;
      for (let k = -8; k <= 8; k++) {
        const off = mod1(best.offset + k / (steps * 8));
        const map: ParamMap = { xs: [0, 1], ys: rev ? [off, off - 1] : [off, off + 1], closed: true };
        const cost = matchCost(a, b, map, 64);
        if (cost < best.cost - 1e-12) best = { map, cost, reversed: rev, offset: off };
      }
    }
  } else {
    for (const rev of dirs) {
      const map: ParamMap = rev ? { xs: [0, 1], ys: [1, 0], closed: false } : IDENTITY_MAP;
      const cost = matchCost(a, b, map);
      if (!best || cost < best.cost - 1e-9 * (1 + cost)) best = { map, cost, reversed: rev, offset: 0 };
    }
  }
  const base = best!;
  if (o.matchCorners === false) return { map: base.map, reversed: base.reversed, offset: base.offset, corners: 0 };
  const pinned = pinCorners(a, b, base.map, o.cornerAngle ?? 50);
  return { map: pinned.map, reversed: base.reversed, offset: base.offset, corners: pinned.count };
}

/** Normalised arc-length positions of sharp corners. */
export function cornerParams(s: ShapeSamples, angle: number): number[] {
  const n = s.pts.length;
  if (n < 8) return [];
  const w = Math.max(1, Math.round(n / 64));
  let pts = s.pts;
  if (s.closed) pts = [...s.pts.slice(n - 1 - w, n - 1), ...s.pts, ...s.pts.slice(1, 1 + w)];
  const idx = findCorners(pts, angle, w);
  const out: number[] = [];
  for (const i of idx) {
    const j = s.closed ? i - w : i;
    if (j < 0 || j > n - 1) continue;
    const u = j / (n - 1);
    if (s.closed && u >= 1 - 1e-9) continue;
    out.push(u);
  }
  return out;
}

/**
 * Pin each corner of A to the nearest corner of B under the base map (within 0.12 of the outline,
 * order preserved). Between pins the map is linear. Returns the base map when nothing pairs up.
 */
export function pinCorners(a: ShapeSamples, b: ShapeSamples, base: ParamMap, angle: number): { map: ParamMap; count: number } {
  const ca = cornerParams(a, angle);
  const cb = cornerParams(b, angle);
  if (!ca.length || !cb.length) return { map: base, count: 0 };
  const closed = base.closed;
  const fwd = base.ys[base.ys.length - 1] >= base.ys[0];
  const pins: [number, number][] = [];
  const unwrapNear = (ub: number, ua: number) => {
    const ref = baseUnwrapped(base, ua);
    while (ub - ref > 0.5) ub -= 1;
    while (ub - ref < -0.5) ub += 1;
    return ub;
  };
  const circ = (x: number, y: number) => {
    const d = Math.abs(x - y);
    return closed ? Math.min(d - Math.floor(d), 1 - (d - Math.floor(d))) : d;
  };
  if (ca.length === cb.length) {
    // same number of corners: pair them in outline order (cyclic shift chosen closest to the base map)
    const order = fwd ? cb.slice() : cb.slice().reverse();
    const shifts = closed ? order.length : 1;
    let bestShift = 0, bestCost = Infinity;
    for (let k = 0; k < shifts; k++) {
      let c = 0;
      ca.forEach((ua, i) => (c += circ(order[(i + k) % order.length], evalMap(base, ua))));
      if (c < bestCost) {
        bestCost = c;
        bestShift = k;
      }
    }
    ca.forEach((ua, i) => pins.push([ua, unwrapNear(order[(i + bestShift) % order.length], ua)]));
  } else {
    const used = new Set<number>();
    for (const ua of ca) {
      const guess = evalMap(base, ua);
      let bi = -1, bd = 0.12;
      cb.forEach((ub, i) => {
        if (used.has(i)) return;
        const d = circ(ub, guess);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      if (bi < 0) continue;
      used.add(bi);
      pins.push([ua, unwrapNear(cb[bi], ua)]);
    }
  }
  if (!pins.length) return { map: base, count: 0 };
  pins.sort((p, q) => p[0] - q[0]);
  // keep monotone in the base direction
  const mono: [number, number][] = [];
  for (const p of pins) {
    const last = mono[mono.length - 1];
    if (!last || (fwd ? p[1] > last[1] : p[1] < last[1])) mono.push(p);
  }
  const xs: number[] = [], ys: number[] = [];
  const y0 = baseUnwrapped(base, 0), y1 = baseUnwrapped(base, 1);
  if (closed) {
    // periodic: the pins, then the first pin one turn later (evalMap wraps x into [xs0, xs0 + 1))
    const turn = fwd ? 1 : -1;
    while (mono.length > 1 && (fwd ? mono[mono.length - 1][1] >= mono[0][1] + turn : mono[mono.length - 1][1] <= mono[0][1] + turn)) mono.pop();
    for (const [x, y] of mono) {
      xs.push(x);
      ys.push(y);
    }
    xs.push(mono[0][0] + 1);
    ys.push(mono[0][1] + turn);
    if (mono.length === 1) {
      // one pin: a pure offset through it
      return { map: { xs: [0, 1], ys: [mono[0][1] - mono[0][0] * turn, mono[0][1] - mono[0][0] * turn + turn], closed }, count: 1 };
    }
  } else {
    xs.push(0);
    ys.push(y0);
    for (const [x, y] of mono) {
      if (x <= 1e-6 || x >= 1 - 1e-6) continue;
      xs.push(x);
      ys.push(y);
    }
    xs.push(1);
    ys.push(y1);
  }
  return { map: { xs, ys, closed }, count: mono.length };
}

/** Base map value without the final wrap (continuous along x). */
function baseUnwrapped(m: ParamMap, x: number): number {
  const { xs, ys } = m;
  let lo = 0;
  while (lo < xs.length - 2 && xs[lo + 1] < x) lo++;
  const dx = xs[lo + 1] - xs[lo];
  const f = dx > 0 ? (x - xs[lo]) / dx : 0;
  return ys[lo] + (ys[lo + 1] - ys[lo]) * f;
}
