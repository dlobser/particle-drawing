/**
 * Ends and corners of the particle line (Look > particle style > Ends and corners). CPU side: cap dot
 * counts, corner detection and packing, and a CPU mirror of the shader's cap / fold tests (unit tests).
 *
 * Caps. The visible band is `halfWidth + spread` either side of the line (spread = sideways scatter), the
 * extent the dots actually reach. A round cap is the half disc of that radius R centred on the end point.
 * Dots are stratified along the line at a fixed spacing; the cap continues that stratification past the end
 * (straight on along the end tangent) for E >= R and keeps a dot iff along^2 + y^2 <= R^2 (y = its sideways
 * offset). So the cap has exactly the body's density per unit area and the body keeps every dot it had (the
 * cap dots come after the body dots, with their own random stream, so nothing of the body moves). Tapered:
 * keep iff along <= 2 (R - |y|), a point 2R out. The same test runs at the ends of the visible part (draw-on
 * head and tail, dash ends): there the dots beyond the end exist already (the hidden part of the line), and
 * a hidden dot within reach of the nearest visible end is kept by the same rule (reveal/math.ts
 * nearestVisible), with the cross-section of that end.
 *
 * Corners (join = round). A corner is a turn concentrated in a short stretch (detectCorners). Within its
 * window the line is taken as the two straight pieces meeting at the corner point c (tangents tA, tB). The
 * plane through c along the bisector (normal m = tA + tB) splits the plane between the pieces: a dot of the
 * incoming piece that lies beyond it (dot(q, m) > 0, q = dot - c; only dots on the inside of the turn can)
 * would double the dots of the outgoing piece. It is reflected through c instead (q -> -q), which lands it in
 * the incoming piece's half of the outer wedge, and kept iff |q| <= R: the outer wedge is filled with a
 * circular fan of radius R at the body's density and the inside holds each point once. Same for the outgoing
 * piece. Arc length is untouched: a folded dot keeps its u (channels, reveal, dashes, forces).
 */
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import { SAMPLE_FLOATS, S_JITTER, S_POS, S_SCATTER, S_WIDTH } from '../bake/layout';
import type { StyleItem } from './registry';

const OWNER = 'style:particles';
export const CAP_MODES = ['flat', 'round', 'tapered'] as const;
export type CapMode = (typeof CAP_MODES)[number];
/** PLook.ends bits: 0-1 cap mode, 2 round joins, 3 round dash ends. */
export const ENDS_JOIN_ROUND = 4;
export const ENDS_DASH_ROUND = 8;
/** Floats per packed corner (3 x vec4: c.xyz s | tA.xyz window | tB.xyz tan(theta/2)). */
export const CORNER_FLOATS = 12;
export const MAX_CORNERS_PER_STROKE = 255;

export function packEnds(style: LookStyle): number {
  const cap = Math.max(0, CAP_MODES.indexOf(readParam<string>(style, OWNER, 'cap') as CapMode));
  const join = readParam<string>(style, OWNER, 'join') === 'sharp' ? 0 : ENDS_JOIN_ROUND;
  const dash = readParam<string>(style, OWNER, 'dashCap') === 'flat' ? 0 : ENDS_DASH_ROUND;
  return cap | join | dash;
}

/** Band half extent at sample i with no draw-on / dash shape applied: half width + sideways scatter. */
export function bandRadius(data: Float32Array, i: number, lookScatter: number, grainAmount: number): number {
  const o = i * SAMPLE_FLOATS;
  const r = 0.5 * Math.max(0, data[o + S_WIDTH]) + (Math.max(0, data[o + S_SCATTER]) + Math.max(0, lookScatter)) * Math.max(0, data[o + S_JITTER]) * Math.max(0, grainAmount);
  return Number.isFinite(r) ? r : 0;
}

/** Number of cap dots before the start and after the end (packed in StrokeRec.pad2 as n0 | n1 << 16). */
export function planCaps(item: Pick<StyleItem, 'bakedData' | 'sampleCount' | 'meanWidth' | 'unitScale'>, style: LookStyle, spacing: number, bodyCount: number): [number, number] {
  const mode = CAP_MODES.indexOf(readParam<string>(style, OWNER, 'cap') as CapMode);
  if (mode <= 0 || !(spacing > 0) || bodyCount <= 0) return [0, 0];
  const sc = (Number(readParam<number>(style, OWNER, 'scatter')) || 0) * (item.unitScale && item.unitScale > 0 ? item.unitScale : 1);
  const ga = Number(readParam<number>(style, OWNER, 'grain.amount')) || 0;
  const k = mode === 2 ? 2 : 1;
  const d = item.bakedData;
  const n = item.sampleCount;
  const radius = (i: number) => (d && n > 0 && d.length >= n * SAMPLE_FLOATS ? bandRadius(d, i, sc, ga) : 0.5 * Math.max(0, item.meanWidth) + sc * ga);
  const count = (R: number) => Math.min(0xffff, Math.max(0, Math.ceil((k * R * 1.02) / spacing)));
  return [count(radius(0)), count(radius(Math.max(0, n - 1)))];
}

/** CPU mirror of the shader's end test: is a dot `along` past the end, `y` across, inside the cap of radius R? */
export function capKeeps(mode: CapMode, along: number, y: number, R: number): boolean {
  if (along <= 0) return true;
  if (mode === 'flat') return false;
  if (mode === 'tapered') return along <= 2 * (R - Math.abs(y));
  return along * along + y * y <= R * R;
}

export interface Corner {
  /** Arc length of the corner along the line. */
  s: number;
  /** Corner point (surface-local). */
  c: [number, number, number];
  tA: [number, number, number];
  tB: [number, number, number];
  /** Half length of the stretch around the corner where the line is replaced by the two straight pieces. */
  window: number;
  /** Turning angle (radians). */
  angle: number;
}

/** Smallest turn treated as a corner, and the largest (hairpins beyond it are left sharp: the bisector degenerates). */
export const CORNER_MIN_ANGLE = (35 * Math.PI) / 180;
export const CORNER_MAX_ANGLE = (165 * Math.PI) / 180;

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
const angleOf = (a: V3, b: V3) => Math.acos(Math.min(1, Math.max(-1, dot(a, b))));

/**
 * Corners of a baked line (samples at even arc spacing h = length / (count - 1)). Scale-free test: the turn
 * between the directions over a window W either side of a gap between samples is at least CORNER_MIN_ANGLE,
 * and doubling the window adds less than 40% (a smooth bend doubles; a kink stays the same). W =
 * max(2.5 h, `window`), so the live stroke (fine spacing) and the committed curve find the same corners.
 */
export function detectCorners(data: Float32Array, count: number, length: number, window: number): Corner[] {
  const out: Corner[] = [];
  if (count < 4 || !(length > 0)) return out;
  const h = length / (count - 1);
  const W = Math.max(2.5 * h, window);
  const k = Math.max(1, Math.round(W / h));
  const P = (i: number): V3 => [data[i * SAMPLE_FLOATS + S_POS], data[i * SAMPLE_FLOATS + S_POS + 1], data[i * SAMPLE_FLOATS + S_POS + 2]];
  const turn = (g: number, w: number) => {
    const a = Math.max(0, g - w), b = Math.min(count - 1, g + 1 + w);
    const din = norm(sub(P(g), P(a))), dout = norm(sub(P(b), P(g + 1)));
    if (!din[0] && !din[1] && !din[2]) return 0;
    if (!dout[0] && !dout[1] && !dout[2]) return 0;
    return angleOf(din, dout);
  };
  const tau = new Float32Array(count);
  for (let g = k; g + 1 + k <= count - 1; g++) tau[g] = turn(g, k);
  let g = k;
  while (g + 1 + k <= count - 1) {
    const t = tau[g];
    if (t < CORNER_MIN_ANGLE) {
      g++;
      continue;
    }
    // local maximum over +-k gaps (first of equals)
    let best = g;
    for (let j = g + 1; j <= Math.min(count - 2 - k, g + k); j++) if (tau[j] > tau[best] + 1e-6) best = j;
    if (best !== g) {
      g = best;
      continue;
    }
    const wide = turn(g, 2 * k);
    if (t <= CORNER_MAX_ANGLE && wide < 1.4 * t) {
      const pa = P(g - k), pg = P(g), pg1 = P(g + 1), pb = P(g + 1 + k);
      const tA = norm(sub(pg, pa)), tB = norm(sub(pb, pg1));
      // corner point: closest approach of the incoming line (pg, tA) and the outgoing line (pg1, tB)
      const w0 = sub(pg, pg1);
      const b = dot(tA, tB), d = dot(tA, w0), e = dot(tB, w0);
      const den = 1 - b * b;
      let c: V3 = [(pg[0] + pg1[0]) / 2, (pg[1] + pg1[1]) / 2, (pg[2] + pg1[2]) / 2];
      let along = 0.5 * h;
      if (den > 1e-6) {
        const sa = (b * e - d) / den, sb = (e - b * d) / den;
        // only trust the intersection when it lies within the gap's reach
        if (sa >= -h && sa <= 2 * h && sb >= -2 * h && sb <= h) {
          const ca: V3 = [pg[0] + tA[0] * sa, pg[1] + tA[1] * sa, pg[2] + tA[2] * sa];
          const cb: V3 = [pg1[0] + tB[0] * sb, pg1[1] + tB[1] * sb, pg1[2] + tB[2] * sb];
          c = [(ca[0] + cb[0]) / 2, (ca[1] + cb[1]) / 2, (ca[2] + cb[2]) / 2];
          along = Math.min(h, Math.max(0, sa));
        }
      }
      if (out.length < MAX_CORNERS_PER_STROKE) out.push({ s: g * h + along, c, tA, tB, window: Math.min(3 * h, W), angle: t });
      g += 2 * k + 1;
      continue;
    }
    g++;
  }
  return out;
}

export function packCorners(corners: Corner[], out: Float32Array, at: number): void {
  corners.forEach((k, i) => {
    const o = (at + i) * CORNER_FLOATS;
    out.set([k.c[0], k.c[1], k.c[2], k.s, k.tA[0], k.tA[1], k.tA[2], k.window, k.tB[0], k.tB[1], k.tB[2], Math.tan(k.angle / 2)], o);
  });
}

/**
 * CPU mirror of the shader's corner fold for one dot on a planar line (normal +Z): `pos` the dot's line point,
 * `side` its side vector, `y` its sideways offset, `d` = s - corner.s. Returns the final in-plane position or
 * null when the dot is dropped.
 */
export function foldAtCorner(k: Corner, d: number, pos: V3, side: V3, y: number, R: number): V3 | null {
  let p = pos, sd = side;
  const t = d < 0 ? k.tA : k.tB;
  if (Math.abs(d) < k.window) {
    p = [k.c[0] + t[0] * d, k.c[1] + t[1] * d, k.c[2] + t[2] * d];
    sd = norm([t[1], -t[0], 0]); // cross(t, +Z)
  }
  const q: V3 = [p[0] + sd[0] * y - k.c[0], p[1] + sd[1] * y - k.c[1], p[2] + sd[2] * y - k.c[2]];
  if (Math.abs(d) >= k.window + R * Math.tan(k.angle / 2)) return [k.c[0] + q[0], k.c[1] + q[1], k.c[2] + q[2]];
  const m: V3 = [k.tA[0] + k.tB[0], k.tA[1] + k.tB[1], k.tA[2] + k.tB[2]];
  const dq = dot(q, m);
  if ((d < 0 && dq > 0) || (d >= 0 && dq < 0)) {
    if (dot(q, q) > R * R) return null;
    return [k.c[0] - q[0], k.c[1] - q[1], k.c[2] - q[2]];
  }
  return [k.c[0] + q[0], k.c[1] + q[1], k.c[2] + q[2]];
}
