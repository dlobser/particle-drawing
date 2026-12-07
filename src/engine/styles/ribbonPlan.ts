/**
 * Ribbon tessellation (spec "ribbons" > Tessellation), pure CPU. A ribbon is a strip through
 * "stations" (arc-length positions along the baked curve); the GPU builds every vertex from the
 * baked samples at those stations as (stroke, u, side).
 *   perSpan:  n extra pieces between each pair of curve points (0 = straight lines between points)
 *   adaptive: as few pieces as keep the strip within a pixel tolerance of the curve (default)
 *   spacing:  one piece every N units
 * A global detail multiplier (0.1..4, keyable) scales all three. Reveal ranges become exact end stations.
 */
import { buildArcLengthTable } from '../../curves/arcLength';
import { segmentCount } from '../../curves/bezier';
import type { StrokeCurve } from '../../core/types';
import { SAMPLE_FLOATS, S_POS, S_WIDTH } from '../bake/layout';

export type TessMode = 'perSpan' | 'adaptive' | 'spacing';

export interface TessParams {
  mode: TessMode;
  perSpan: number;
  tolerancePx: number;
  spacing: number;
  /** Global multiplier 0.1..4: higher = more pieces. */
  detail: number;
}

const STEPS = 32;

/** Arc-length fraction (0..1) of every curve point (anchor) of a Bezier curve, first 0 and last 1. */
export function anchorFractions(curve: Pick<StrokeCurve, 'closed' | 'points'>): number[] {
  const path = { closed: curve.closed, points: curve.points };
  const segs = segmentCount(path);
  if (segs < 1) return [0, 1];
  const t = buildArcLengthTable(path, STEPS);
  const total = t.total || 1;
  const out: number[] = [];
  for (let k = 0; k <= segs; k++) out.push(t.lengths[Math.min(t.lengths.length - 1, k * STEPS)] / total);
  out[0] = 0;
  out[out.length - 1] = 1;
  return out;
}

/** Position of baked sample i (CPU copy). */
function pos(data: Float32Array, i: number): [number, number, number] {
  const o = i * SAMPLE_FLOATS + S_POS;
  return [data[o], data[o + 1], data[o + 2]];
}

function distToSegment(p: number[], a: number[], b: number[]): number {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  const t = l2 > 0 ? Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2)) : 0;
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
}

export interface StationInput {
  /** Arc length of the stroke (units). */
  length: number;
  /** Baked samples (bake/layout.ts) and their count. */
  data?: Float32Array;
  count: number;
  /** Anchor arc fractions (perSpan); absent = evenly spaced spans of the baked samples. */
  anchors?: number[];
  tess: TessParams;
  /** Units per canvas pixel at the stroke (adaptive tolerance). */
  unitsPerPx: number;
  /** Visible arc range [s0, s1] (draw-on); stations clip to it with exact end stations. */
  range?: [number, number];
}

/** Station arc lengths, ascending, first = range start, last = range end (at least 2). */
export function buildStations(inp: StationInput): number[] {
  const L = Math.max(0, inp.length);
  const [r0, r1] = inp.range ?? [0, L];
  const s0 = Math.max(0, Math.min(L, r0)), s1 = Math.max(s0, Math.min(L, r1));
  const detail = Math.min(16, Math.max(0.1, inp.tess.detail || 1)); // global detail (0.1..4) x render tessellation multiplier
  let full: number[];
  if (L <= 1e-6) return [s0, s1];
  if (inp.tess.mode === 'spacing') {
    const step = Math.max(0.05, inp.tess.spacing) / detail;
    const n = Math.max(1, Math.round(L / step));
    full = Array.from({ length: n + 1 }, (_, i) => (L * i) / n);
  } else if (inp.tess.mode === 'perSpan') {
    const anchors = inp.anchors ?? [0, 1];
    const extra = Math.max(0, Math.round(Math.max(0, inp.tess.perSpan) * detail));
    full = [];
    for (let k = 0; k < anchors.length - 1; k++) {
      const a = anchors[k] * L, b = anchors[k + 1] * L;
      for (let j = 0; j <= extra; j++) full.push(a + ((b - a) * j) / (extra + 1));
    }
    full.push(L);
  } else {
    // adaptive: greedy chords over the baked samples within the tolerance (units)
    const data = inp.data;
    const n = inp.count;
    if (!data || n < 3) full = [0, L];
    else {
      const tol = Math.max(1e-4, (Math.max(0.01, inp.tess.tolerancePx) * Math.max(1e-6, inp.unitsPerPx)) / detail);
      const idx = [0];
      let a = 0;
      while (a < n - 1) {
        let b = a + 1;
        // pieces span at most 48 baked samples (keeps this linear and shading smooth on long straights)
        while (b + 1 < n && b - a < 48) {
          const pa = pos(data, a), pb = pos(data, b + 1);
          let ok = true;
          for (let m = a + 1; m <= b; m++) {
            if (distToSegment(pos(data, m), pa, pb) > tol) {
              ok = false;
              break;
            }
          }
          if (!ok) break;
          b++;
        }
        idx.push(b);
        a = b;
      }
      full = idx.map((i) => (L * i) / (n - 1));
    }
  }
  // clip to the visible range with exact ends
  const out = [s0];
  for (const s of full) if (s > s0 + 1e-6 && s < s1 - 1e-6) out.push(s);
  out.push(s1);
  return out;
}

/**
 * Stations of a growing live stroke: every `every`-th baked sample (samples sit at i x length/(count-1))
 * plus the end. Earlier stations never move as the stroke grows.
 */
export function liveStations(length: number, count: number, every: number): number[] {
  if (count < 2 || length <= 1e-6) return [0, Math.max(0, length)];
  const ds = length / (count - 1);
  const k = Math.max(1, Math.floor(every));
  const out: number[] = [];
  for (let i = 0; i < count - 1; i += k) out.push(i * ds);
  if (length - out[out.length - 1] > ds * 1e-3) out.push(length);
  return out;
}

/** Texture U helpers that need integration along the stroke. */
export function widthRelativeU(data: Float32Array, count: number, length: number, s: number[]): number[] {
  // cumulative integral of ds / width over the baked samples, interpolated at s
  const cum = new Float64Array(count);
  const ds = count > 1 ? length / (count - 1) : 0;
  for (let i = 1; i < count; i++) {
    const w0 = Math.max(1e-3, data[(i - 1) * SAMPLE_FLOATS + S_WIDTH]);
    const w1 = Math.max(1e-3, data[i * SAMPLE_FLOATS + S_WIDTH]);
    cum[i] = cum[i - 1] + ds * 0.5 * (1 / w0 + 1 / w1);
  }
  return s.map((x) => {
    if (count < 2 || ds <= 0) return 0;
    const f = Math.min(count - 1, Math.max(0, x / ds));
    const i = Math.min(count - 2, Math.floor(f));
    return cum[i] + (cum[i + 1] - cum[i]) * (f - i);
  });
}

/** Fractional curve-point index at each arc length (one tile per point = U 1 per span). */
export function pointIndexU(anchors: number[], length: number, s: number[]): number[] {
  return s.map((x) => {
    const u = length > 0 ? x / length : 0;
    let k = 0;
    while (k < anchors.length - 2 && anchors[k + 1] <= u) k++;
    const a = anchors[k], b = anchors[k + 1] ?? 1;
    return k + (b > a ? (u - a) / (b - a) : 0);
  });
}

/** Visible arc range of a simple forward/reverse draw-on, else the whole stroke. */
export function revealRange(reveal: Record<string, unknown> | undefined, length: number): [number, number] {
  if (!reveal) return [0, length];
  const head = Number(reveal.head ?? 1);
  const seg = reveal.mode === 'segment';
  const abs = reveal.absolute === true;
  const segLen = Number(reveal.segLength ?? 0.25) * (abs ? 1 / Math.max(length, 1e-6) : 1);
  const dir = (reveal.direction as string) ?? 'forward';
  if (dir !== 'forward' && dir !== 'reverse') return [0, length];
  if (head <= 0) return [0, 0];
  const ve = Math.min(1, head);
  const vs = seg ? Math.max(0, head - segLen) : 0;
  if (vs >= ve) return [0, 0];
  return dir === 'forward' ? [vs * length, ve * length] : [(1 - ve) * length, (1 - vs) * length];
}

type V3 = [number, number, number];
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Tube ring at a station (CPU mirror of ribbonShader.ts tubePoint, for tests): N points around tangent t with
 * side = cross(t, normal) (the ribbon's right side) and up = cross(side, t) (along the surface normal), at
 * side x cos(phi) x h + up x sin(phi) x h x depth, phi = 2 pi k / N. V = 0.5 + 0.5 cos(phi): 1 on the right,
 * 0.5 over and under the surface, 0 on the left (the flat ribbon's V across both halves of the tube).
 */
export function tubeRing(t: V3, normal: V3, h: number, depth: number, sides: number): { p: V3; v: number }[] {
  const s = cross3(t, normal);
  const sl = Math.hypot(...s) || 1;
  const side: V3 = [s[0] / sl, s[1] / sl, s[2] / sl];
  const up = cross3(side, t);
  const N = Math.max(3, Math.floor(sides));
  return Array.from({ length: N }, (_, k) => {
    const phi = (2 * Math.PI * k) / N;
    const c = Math.cos(phi) * h, d = Math.sin(phi) * h * depth;
    return { p: [side[0] * c + up[0] * d, side[1] * c + up[1] * d, side[2] * c + up[2] * d] as V3, v: 0.5 + 0.5 * Math.cos(phi) };
  });
}
