/** Channel curve operations for the Line Curves strip (pure). Curves are over normalised arc length u. */
import { type Curve1D, type CurveKey, evaluateCurve1D, fitCurve1D, resolveSlopes } from '../../curves/curve1d';

/** Channels shown as lanes, with display ranges. */
export const LANES: { id: string; label: string; range: (c?: Curve1D) => [number, number] }[] = [
  { id: 'width', label: 'Width', range: (c) => [0, Math.max(10, niceMax(c) * 1.25)] },
  { id: 'hue', label: 'Hue', range: () => [-180, 180] },
  { id: 'saturation', label: 'Saturation', range: () => [0, 2] },
  { id: 'brightness', label: 'Brightness', range: () => [0, 2] },
  { id: 'opacity', label: 'Opacity', range: () => [0, 1] },
  { id: 'scatter', label: 'Scatter', range: (c) => [0, Math.max(10, niceMax(c) * 1.25)] },
  { id: 'density', label: 'Density', range: () => [0, 3] },
  { id: 'dotSize', label: 'Dot size', range: () => [0, 3] },
  { id: 'profileMix', label: 'Profile mix', range: () => [0, 1] },
  { id: 'jitter', label: 'Jitter', range: () => [0, 3] },
];

function niceMax(c?: Curve1D): number {
  if (!c?.keys.length) return 0;
  return Math.max(...c.keys.map((k) => k[1]));
}

export function sampleCurve(c: Curve1D, n = 129): { xs: number[]; ys: number[] } {
  const slopes = resolveSlopes(c.keys);
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < n; i++) {
    xs.push(i / (n - 1));
    ys.push(evaluateCurve1D(c, i / (n - 1), slopes));
  }
  return { xs, ys };
}

const tolFor = (ys: number[]) => Math.max(1e-4, (Math.max(...ys) - Math.min(...ys)) * 0.01);

/** Average neighbouring values; `amount` 0..1, refitted to few keys. */
export function smoothCurve1D(c: Curve1D, amount = 0.5, passes = 3): Curve1D {
  const { xs, ys } = sampleCurve(c);
  let v = ys;
  for (let p = 0; p < passes; p++) {
    v = v.map((y, i) => {
      const a = v[Math.max(0, i - 1)], b = v[Math.min(v.length - 1, i + 1)];
      return y + ((a + b) / 2 - y) * amount;
    });
  }
  return { ...fitCurve1D(xs, v, tolFor(v)), interp: c.interp };
}

const mapKeys = (c: Curve1D, f: (k: CurveKey) => CurveKey): Curve1D => ({ ...c, keys: c.keys.map((k) => f([...k] as CurveKey)) });

export function scaleCurve1D(c: Curve1D, k: number): Curve1D {
  return mapKeys(c, (q) => [q[0], q[1] * k, q[2] == null ? q[2] : q[2] * k, q[3] == null ? q[3] : q[3] * k]);
}

export function offsetCurve1D(c: Curve1D, d: number): Curve1D {
  return mapKeys(c, (q) => [q[0], q[1] + d, q[2], q[3]]);
}

/** Flip along the line (u -> 1 - u). */
export function flipCurve1D(c: Curve1D): Curve1D {
  const s = resolveSlopes(c.keys);
  return { ...c, keys: c.keys.map((k, i) => [1 - k[0], k[1], -s.outS[i], -s.inS[i]] as CurveKey).reverse() };
}

/** Mirror values about their mean (high becomes low). */
export function invertCurve1D(c: Curve1D): Curve1D {
  if (!c.keys.length) return c;
  const ys = c.keys.map((k) => k[1]);
  const mid = (Math.max(...ys) + Math.min(...ys)) / 2;
  return mapKeys(c, (q) => [q[0], 2 * mid - q[1], q[2] == null ? q[2] : -q[2], q[3] == null ? q[3] : -q[3]]);
}

/**
 * Replace the section covered by freehand samples (u, value) with a fit of the samples; keys
 * outside the section are kept, and the edges are joined to the old curve.
 */
export function replaceSection(c: Curve1D | undefined, samples: readonly [number, number][], neutral: number): Curve1D {
  const base: Curve1D = c?.keys.length ? c : { keys: [[0, neutral], [1, neutral]] };
  const pts = [...samples].filter((p) => p[0] >= 0 && p[0] <= 1).sort((a, b) => a[0] - b[0]);
  if (pts.length < 2) return base;
  const u0 = pts[0][0], u1 = pts[pts.length - 1][0];
  const fit = fitCurve1D(pts.map((p) => p[0]), pts.map((p) => p[1]), tolFor(pts.map((p) => p[1])));
  const keys: CurveKey[] = base.keys.filter((k) => k[0] < u0 - 1e-3 || k[0] > u1 + 1e-3).map((k) => [k[0], k[1]] as CurveKey);
  keys.push(...fit.keys);
  keys.sort((a, b) => a[0] - b[0]);
  if (keys[0][0] > 0) keys.unshift([0, evaluateCurve1D(base, 0)]);
  if (keys[keys.length - 1][0] < 1) keys.push([1, evaluateCurve1D(base, 1)]);
  return { ...base, keys };
}

// ------------------------------------------------------------------ dynamics offset layer

/** Channel curves as last generated from the pen (kept on a stroke once it has manual channel edits). */
export type DynamicsBase = Record<string, Curve1D>;

/**
 * A manual channel edit: remember the generated curves the first time a stroke's channels are edited
 * by hand (`stroke.dynamicsBase`), so Re-run dynamics can keep the edits as an offset layer.
 */
export function markManualEdit<S extends { channels: Record<string, Curve1D>; dynamicsBase?: unknown }>(before: S, after: S): S {
  if (before.dynamicsBase) return after;
  return { ...after, dynamicsBase: JSON.parse(JSON.stringify(before.channels ?? {})) as DynamicsBase };
}

const OFFSET_SAMPLES = 65;

/**
 * Re-run dynamics keeping manual edits: for each regenerated channel, offset(u) = current(u) - base(u)
 * (the hand edits since the curves were generated) is added on top of the new curve. Channels without
 * a base are replaced. Returns the new channels and the new base (the freshly generated curves).
 */
export function rerunWithOffsets(
  current: Record<string, Curve1D>, base: DynamicsBase | undefined, generated: Record<string, Curve1D>,
): { channels: Record<string, Curve1D>; base: DynamicsBase | undefined; kept: string[] } {
  const channels: Record<string, Curve1D> = { ...current };
  const kept: string[] = [];
  for (const [id, gen] of Object.entries(generated)) {
    const b = base?.[id], cur = current[id];
    if (!b || !cur) {
      channels[id] = gen;
      continue;
    }
    const cs = resolveSlopes(cur.keys), bs = resolveSlopes(b.keys), gs = resolveSlopes(gen.keys);
    const xs: number[] = [], ys: number[] = [];
    let any = false;
    for (let i = 0; i < OFFSET_SAMPLES; i++) {
      const u = i / (OFFSET_SAMPLES - 1);
      const off = evaluateCurve1D(cur, u, cs) - evaluateCurve1D(b, u, bs);
      if (Math.abs(off) > 1e-6) any = true;
      xs.push(u);
      ys.push(evaluateCurve1D(gen, u, gs) + off);
    }
    if (!any) {
      channels[id] = gen;
      continue;
    }
    channels[id] = { ...fitCurve1D(xs, ys, tolFor(ys) * 0.25), interp: gen.interp };
    kept.push(id);
  }
  return { channels, base: kept.length ? { ...generated } : undefined, kept };
}
