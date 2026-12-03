/**
 * CPU mirror of the reveal + dash evaluation in reveal.wgsl.ts. Same inputs (the packed parameter
 * block), same maths, so unit tests here cover the shader. Keep the two in step.
 *
 * Reveal (spec "drawon"):
 *   x = u (forward) | 1 - u (reverse) | |u - c| / max(c, 1 - c) (fromCenter) | 1 - that (toCenter)
 *   visibleStart = whole ? 0 : max(0, head - segLength);  visibleEnd = min(1, head)
 *   visible when visibleStart <= x <= visibleEnd (head <= 0 hides everything)
 *   k = saturate((x - (head - L)) / L), L = segLength (segment) or shapeLength (whole);
 *   targets *= shape(k); in whole mode points further than L behind the head keep their width.
 *   tailFade softens the inner ends (not the line's own ends).
 * Dashes (spec "echo" > Dashes):
 *   s = u * strokeLength - offset; phase = fract(s / (length + gap)); on = phase < length / (length + gap)
 *   k = phase / (length / (length + gap)) drives dash.shape. count > 0 fits exactly N periods.
 *   Length/gap curves (over u at the dash centre) and jitter (hash of seed + dash index) change the
 *   on-fraction of each period; a pattern list cycles dash-length multipliers (exact, variable period).
 */
import { pcgHash } from '../../core/random';
import {
  P_DASH0, P_DASH1, P_DGAP, P_DLEN, P_DSHAPE, P_MISC, P_PATTERN, P_REVEAL0, P_REVEAL1, P_SHAPE,
  STROKE_PARAM_FLOATS, TABLE_SIZE,
} from './params';

export interface DotMods {
  /** 0 = hidden. Multiplies opacity (soft ends). */
  alpha: number;
  width: number;
  opacity: number;
  scatter: number;
  density: number;
  dotSize: number;
}

const sat = (x: number) => Math.min(1, Math.max(0, x));

export function table(p: Float32Array, o: number, x: number): number {
  const f = sat(x) * (TABLE_SIZE - 1);
  const i = Math.min(Math.floor(f), TABLE_SIZE - 2);
  const t = f - i;
  return p[o + i] * (1 - t) + p[o + i + 1] * t;
}

function applyShape(m: DotMods, mask: number, v: number) {
  if (mask & 1) m.width *= v;
  if (mask & 2) m.opacity *= v;
  if (mask & 4) m.scatter *= v;
  if (mask & 8) m.density *= v;
  if (mask & 16) m.dotSize *= v;
}

const toUnit = (h: number) => (h >>> 8) / 16777216;
const hash2 = (a: number, b: number) => pcgHash((a ^ pcgHash(b >>> 0)) >>> 0);

export function strokeMods(p: Float32Array, slot: number, u: number): DotMods {
  const o = slot * STROKE_PARAM_FLOATS;
  const m: DotMods = { alpha: 1, width: 1, opacity: 1, scatter: 1, density: 1, dotSize: 1 };
  const mask = p[o + P_REVEAL1 + 3] | 0;

  // ---- reveal
  const segment = p[o + P_REVEAL0] > 0.5;
  const head = p[o + P_REVEAL0 + 1];
  const seg = p[o + P_REVEAL0 + 2];
  const shapeLen = p[o + P_REVEAL0 + 3];
  const dir = p[o + P_REVEAL1] | 0;
  const fade = p[o + P_REVEAL1 + 1];
  const c = p[o + P_REVEAL1 + 2];
  let x = u;
  if (dir === 1) x = 1 - u;
  else if (dir >= 2) {
    const half = Math.max(Math.max(c, 1 - c), 1e-6);
    x = Math.abs(u - c) / half;
    if (dir === 3) x = 1 - x;
  }
  const start = segment ? Math.max(0, head - seg) : 0;
  const end = Math.min(1, head);
  if (head <= 0 || x < start || x > end || start >= 0.99999) {
    m.alpha = 0;
    return m;
  }
  if (fade > 0) {
    if (end < 1) m.alpha *= sat((end - x) / fade);
    if (start > 0) m.alpha *= sat((x - start) / fade);
  }
  const L = segment ? seg : shapeLen;
  if (p[o + P_MISC + 1] > 0.5 && L > 0) {
    const kr = (x - (head - L)) / L;
    if (segment || kr >= 0) applyShape(m, mask, table(p, o + P_SHAPE, kr));
  }

  // ---- dashes
  if (p[o + P_DASH0] > 0.5) {
    const len = p[o + P_MISC];
    let dl = p[o + P_DASH0 + 1];
    let gl = p[o + P_DASH0 + 2];
    const count = p[o + P_DASH1];
    if (count > 0) {
      const period = len / count;
      const f = dl / (dl + gl);
      dl = period * f;
      gl = period - dl;
    }
    const s = u * len - p[o + P_DASH0 + 3];
    const n = p[o + P_DASH1 + 3] | 0;
    const seed = p[o + P_DASH1 + 2] >>> 0;
    const jitter = p[o + P_DASH1 + 1];
    let on = false, k = 0;
    if (n > 0) {
      let cycle = 0;
      for (let i = 0; i < n; i++) cycle += dl * p[o + P_PATTERN + i] + gl;
      let ph = s - Math.floor(s / cycle) * cycle;
      for (let i = 0; i < n; i++) {
        const d = dl * p[o + P_PATTERN + i];
        if (ph < d) {
          on = true;
          k = ph / d;
          break;
        }
        ph -= d + gl;
        if (ph < 0) break;
      }
    } else {
      const P = dl + gl;
      const cell = Math.floor(s / P);
      const ph = (s - cell * P) / P;
      let onF = dl / P;
      if (p[o + P_MISC + 3] > 0.5) {
        const uc = sat(((cell + 0.5) * P + p[o + P_DASH0 + 3]) / Math.max(len, 1e-6));
        const a = dl * table(p, o + P_DLEN, uc), b = gl * table(p, o + P_DGAP, uc);
        onF = a + b > 0 ? a / (a + b) : 0;
      }
      if (jitter > 0) onF = sat(onF * (1 + jitter * (toUnit(hash2(seed, cell | 0)) * 2 - 1)));
      on = ph < onF;
      k = onF > 0 ? ph / onF : 0;
    }
    if (!on) {
      m.alpha = 0;
      return m;
    }
    if (p[o + P_MISC + 2] > 0.5) applyShape(m, mask || 1, table(p, o + P_DSHAPE, k));
  }
  return m;
}

/**
 * Where the visible part of the line begins or ends near u (for round particle ends, styles/particleEnds.ts):
 * the draw-on ends (start and end of the visible x range, mapped back to u for the direction) and, with
 * `dashes`, the end of the dash before u and the start of the next one. Up to 6 values in u (may lie outside
 * 0..1); WGSL strokeEdges mirrors this.
 */
export function strokeEdges(p: Float32Array, slot: number, u: number, dashes: boolean): number[] {
  const o = slot * STROKE_PARAM_FLOATS;
  const out: number[] = [];
  const segment = p[o + P_REVEAL0] > 0.5;
  const head = p[o + P_REVEAL0 + 1];
  if (head <= 0) return out;
  const dir = p[o + P_REVEAL1] | 0;
  const c = p[o + P_REVEAL1 + 2];
  const half = Math.max(Math.max(c, 1 - c), 1e-6);
  for (const xb of [segment ? Math.max(0, head - p[o + P_REVEAL0 + 2]) : 0, Math.min(1, head)]) {
    if (dir === 0) out.push(xb);
    else if (dir === 1) out.push(1 - xb);
    else {
      const d = (dir === 2 ? xb : 1 - xb) * half;
      out.push(c - d, c + d);
    }
  }
  if (dashes && p[o + P_DASH0] > 0.5) {
    const len = p[o + P_MISC];
    let dl = p[o + P_DASH0 + 1];
    let gl = p[o + P_DASH0 + 2];
    const count = p[o + P_DASH1];
    if (count > 0) {
      const period = len / count;
      const f = dl / (dl + gl);
      dl = period * f;
      gl = period - dl;
    }
    const off = p[o + P_DASH0 + 3];
    const s = u * len - off;
    const n = p[o + P_DASH1 + 3] | 0;
    let a = NaN, b = NaN;
    if (n > 0) {
      let cycle = 0;
      for (let i = 0; i < n; i++) cycle += dl * p[o + P_PATTERN + i] + gl;
      const base = Math.floor(s / cycle) * cycle;
      const ph = s - base;
      let pos = 0;
      for (let i = 0; i < n; i++) {
        const d = dl * p[o + P_PATTERN + i];
        if (ph < pos + d) break; // inside a dash
        if (ph < pos + d + gl) {
          a = base + pos + d;
          b = base + pos + d + gl;
          break;
        }
        pos += d + gl;
      }
    } else {
      const P = dl + gl;
      const cell = Math.floor(s / P);
      let onF = dl / P;
      if (p[o + P_MISC + 3] > 0.5) {
        const uc = sat(((cell + 0.5) * P + off) / Math.max(len, 1e-6));
        const ta = dl * table(p, o + P_DLEN, uc), tb = gl * table(p, o + P_DGAP, uc);
        onF = ta + tb > 0 ? ta / (ta + tb) : 0;
      }
      const jitter = p[o + P_DASH1 + 1];
      if (jitter > 0) onF = sat(onF * (1 + jitter * (toUnit(hash2(p[o + P_DASH1 + 2] >>> 0, cell | 0)) * 2 - 1)));
      a = (cell + onF) * P;
      b = (cell + 1) * P;
    }
    if (len > 0 && Number.isFinite(a)) out.push((a + off) / len, (b + off) / len);
  }
  return out;
}

/**
 * Nearest visible point (in u) to a hidden point u within `reach` units along a line of `length` units, or -1.
 * Edges are nudged a hair into the visible side so strokeMods there is visible.
 */
export function nearestVisible(p: Float32Array, slot: number, u: number, length: number, reach: number, dashes: boolean): number {
  if (!(reach > 0) || !(length > 0)) return -1;
  const eps = Math.min(1e-4, 1e-3 / length);
  let best = -1, bestD = reach;
  for (const e of strokeEdges(p, slot, u, dashes)) {
    const d = Math.abs(e - u) * length;
    if (d > bestD) continue;
    const t = Math.min(1, Math.max(0, e + (e >= u ? eps : -eps)));
    if (strokeMods(p, slot, t).alpha > 0) {
      best = t;
      bestD = d;
    }
  }
  return best;
}
