/**
 * 1D curves: response curves, cross-section profiles, per-stroke channel curves.
 * Keys are [x, y, inSlope?, outSlope?]. Missing (undefined/null) slopes are "auto"
 * (monotone Fritsch-Carlson, so auto curves never overshoot their keys).
 * Between keys the curve is a cubic Hermite in x.
 */

export type CurveKey = [number, number, (number | null)?, (number | null)?];

export interface Curve1D {
  keys: CurveKey[];
  /** bezier (Hermite, default), linear, or step (hold each key until the next). */
  interp?: 'bezier' | 'linear' | 'step';
}

export const LUT_SIZE = 256;

export function sortKeys(c: Curve1D): Curve1D {
  return { ...c, keys: [...c.keys].sort((a, b) => a[0] - b[0]) };
}

/** Resolved in/out slopes for every key (auto slopes filled in). */
export function resolveSlopes(keys: readonly CurveKey[]): { inS: number[]; outS: number[] } {
  const n = keys.length;
  const secant: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = keys[i + 1][0] - keys[i][0];
    secant.push(dx > 0 ? (keys[i + 1][1] - keys[i][1]) / dx : 0);
  }
  const auto: number[] = [];
  for (let i = 0; i < n; i++) {
    if (n < 2) auto.push(0);
    else if (i === 0) auto.push(secant[0]);
    else if (i === n - 1) auto.push(secant[n - 2]);
    else {
      const a = secant[i - 1], b = secant[i];
      if (a * b <= 0) auto.push(0);
      else {
        // harmonic-mean style monotone slope
        auto.push((3 * a * b) / (Math.max(a, b) + 2 * Math.min(a, b)) || 0);
      }
    }
  }
  // End slopes: clamp so the end segment stays monotone.
  if (n >= 2) {
    auto[0] = clampEnd(auto[0], secant[0]);
    auto[n - 1] = clampEnd(auto[n - 1], secant[n - 2]);
  }
  const inS = keys.map((k, i) => (k[2] ?? null) === null ? auto[i] : (k[2] as number));
  const outS = keys.map((k, i) => (k[3] ?? null) === null ? auto[i] : (k[3] as number));
  return { inS, outS };
}

function clampEnd(m: number, sec: number): number {
  if (m * sec <= 0) return 0;
  return Math.abs(m) > 3 * Math.abs(sec) ? 3 * sec : m;
}

export function hermite(y0: number, y1: number, m0: number, m1: number, dx: number, t: number): number {
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 * dx + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * m1 * dx;
}

/** Evaluate at x. Outside the key range the end values are held. */
export function evaluateCurve1D(c: Curve1D, x: number, slopes = resolveSlopes(c.keys)): number {
  const k = c.keys;
  if (k.length === 0) return 0;
  if (x <= k[0][0]) return k[0][1];
  if (x >= k[k.length - 1][0]) return k[k.length - 1][1];
  let lo = 0, hi = k.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (k[mid][0] <= x) lo = mid; else hi = mid;
  }
  const a = k[lo], b = k[hi];
  const dx = b[0] - a[0];
  if (dx <= 0) return b[1];
  const t = (x - a[0]) / dx;
  if (c.interp === 'step') return a[1];
  if (c.interp === 'linear') return a[1] + (b[1] - a[1]) * t;
  return hermite(a[1], b[1], slopes.outS[lo], slopes.inS[hi], dx, t);
}

/** Bake to a lookup table of `size` entries over [x0, x1]. */
export function bakeLUT(c: Curve1D, size = LUT_SIZE, x0 = 0, x1 = 1): Float32Array {
  const out = new Float32Array(size);
  const slopes = resolveSlopes(c.keys);
  for (let i = 0; i < size; i++) out[i] = evaluateCurve1D(c, x0 + ((x1 - x0) * i) / (size - 1), slopes);
  return out;
}

/** Linear lookup into a LUT covering x in [0,1]. */
export function sampleLUT(lut: ArrayLike<number>, x: number): number {
  const n = lut.length;
  const f = Math.min(Math.max(x, 0), 1) * (n - 1);
  const i = Math.min(Math.floor(f), n - 2);
  const t = f - i;
  return lut[i] * (1 - t) + lut[i + 1] * t;
}

/**
 * Inverse-CDF table for a cross-section profile. The profile is a density over x in [0,1]
 * (left edge to right edge); negative values count as zero. Entry j answers: for a uniform
 * random p = j/(size-1), where across the width (v in -1..1) should the dot go?
 */
export function buildInverseCDF(profile: Curve1D, size = LUT_SIZE, resolution = 1024): Float32Array {
  const slopes = resolveSlopes(profile.keys);
  const cdf = new Float64Array(resolution + 1);
  let prev = Math.max(0, evaluateCurve1D(profile, 0, slopes));
  for (let i = 1; i <= resolution; i++) {
    const d = Math.max(0, evaluateCurve1D(profile, i / resolution, slopes));
    cdf[i] = cdf[i - 1] + (prev + d) * 0.5;
    prev = d;
  }
  const total = cdf[resolution];
  const out = new Float32Array(size);
  if (!(total > 1e-12)) {
    for (let j = 0; j < size; j++) out[j] = (2 * j) / (size - 1) - 1; // uniform fallback
    return out;
  }
  for (let i = 0; i <= resolution; i++) cdf[i] /= total;
  let seg = 0;
  for (let j = 0; j < size; j++) {
    const p = j / (size - 1);
    while (seg < resolution - 1 && cdf[seg + 1] < p) seg++;
    const c0 = cdf[seg], c1 = cdf[seg + 1];
    const t = c1 > c0 ? Math.min(1, Math.max(0, (p - c0) / (c1 - c0))) : 0;
    const x = (seg + t) / resolution;
    out[j] = x * 2 - 1;
  }
  return out;
}

/** Fit a curve to sampled (x, y) data within tolerance (Ramer-Douglas-Peucker on y). Auto slopes. */
export function fitCurve1D(xs: readonly number[], ys: readonly number[], tolerance: number): Curve1D {
  const n = Math.min(xs.length, ys.length);
  if (n === 0) return { keys: [] };
  if (n === 1) return { keys: [[xs[0], ys[0]]] };
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1, wi = -1;
    for (let i = a + 1; i < b; i++) {
      const t = xs[b] > xs[a] ? (xs[i] - xs[a]) / (xs[b] - xs[a]) : 0;
      const e = Math.abs(ys[i] - (ys[a] + (ys[b] - ys[a]) * t));
      if (e > worst) {
        worst = e;
        wi = i;
      }
    }
    if (wi > 0 && worst > tolerance) {
      keep[wi] = 1;
      stack.push([a, wi], [wi, b]);
    }
  }
  const keys: CurveKey[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) keys.push([xs[i], ys[i]]);
  return { keys };
}

export const constantCurve = (v: number): Curve1D => ({ keys: [[0, v], [1, v]] });
