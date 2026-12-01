/**
 * Eraser maths (pure, no DOM / store). Spec "brush" > "Colour, background, eraser ...":
 *  - whole: remove every stroke the eraser touches
 *  - cut:   split strokes where the eraser crosses and remove the covered part; channel curves are
 *           sliced so both halves keep their values (edit/ops.ts cutStroke + curves sliceCurve1D)
 *  - soft:  lower the opacity channel under the eraser (only `channels.opacity` changes)
 *
 * Coverage is measured on the stroke's projected outline (canvas px polyline from
 * `engine.strokeOutline`, baked samples evenly spaced in arc length, so sample i is at u = i/(n-1)).
 */
import { clone, newId, type Stroke } from '../../core';
import { type Curve1D, evaluateCurve1D, fitCurve1D } from '../../curves/curve1d';
import { cutStroke, strokePath, withPath } from '../edit/ops';
import { anchorCount } from '../../curves/bezier';
import { isNurbsCurve } from '../../curves/nurbsStroke';

export type EraserMode = 'whole' | 'cut' | 'soft';
export type Interval = [number, number];

/** The eraser footprint for one pointer move: a capsule from (ax, ay) to (bx, by) with radius r (px). */
export interface Capsule {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
}

export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const capsuleDist = (c: Capsule, x: number, y: number) => distToSegment(x, y, c.ax, c.ay, c.bx, c.by);

/** True when any part of the outline (stroke width included) is under the capsule. */
export function outlineTouches(outline: ArrayLike<number>, c: Capsule): boolean {
  const n = Math.floor(outline.length / 3);
  for (let i = 0; i < n; i++) {
    const x = outline[i * 3], y = outline[i * 3 + 1], hw = outline[i * 3 + 2];
    const x2 = i + 1 < n ? outline[i * 3 + 3] : x, y2 = i + 1 < n ? outline[i * 3 + 4] : y;
    // test the outline segment against the capsule's spine (segment-segment distance, sampled)
    const len = Math.hypot(x2 - x, y2 - y);
    const steps = Math.max(1, Math.ceil(len / Math.max(1, c.r * 0.5)));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      if (capsuleDist(c, x + (x2 - x) * t, y + (y2 - y) * t) <= c.r + hw) return true;
    }
  }
  return false;
}

/**
 * Arc-length intervals (u in 0..1) of the stroke's centre line under the capsule, accurate to about
 * `stepPx` canvas px. Sorted, non-overlapping.
 */
export function coveredIntervals(outline: ArrayLike<number>, c: Capsule, stepPx = 1): Interval[] {
  const n = Math.floor(outline.length / 3);
  if (n < 2) return n === 1 && capsuleDist(c, outline[0], outline[1]) <= c.r ? [[0, 1]] : [];
  const out: Interval[] = [];
  let start = -1;
  let prevU = 0;
  for (let i = 0; i < n - 1; i++) {
    const x = outline[i * 3], y = outline[i * 3 + 1];
    const x2 = outline[i * 3 + 3], y2 = outline[i * 3 + 4];
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x, y2 - y) / stepPx));
    const last = i === n - 2;
    for (let k = 0; k < steps + (last ? 1 : 0); k++) {
      const t = k / steps;
      const u = (i + t) / (n - 1);
      const inside = capsuleDist(c, x + (x2 - x) * t, y + (y2 - y) * t) <= c.r;
      if (inside && start < 0) start = k === 0 && i === 0 ? 0 : (u + prevU) / 2;
      else if (!inside && start >= 0) {
        out.push([start, (u + prevU) / 2]);
        start = -1;
      }
      prevU = u;
    }
  }
  if (start >= 0) out.push([start, 1]);
  return out;
}

/** Merge overlapping / touching intervals. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const s = [...list].sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const iv of s) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

/** The parts of 0..1 not covered, dropping pieces shorter than `minLength` (in u). */
export function keptIntervals(covered: Interval[], minLength = 0): Interval[] {
  const out: Interval[] = [];
  let at = 0;
  for (const [a, b] of mergeIntervals(covered)) {
    if (a - at > minLength) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (1 - at > minLength) out.push([at, 1]);
  return out;
}

/** Open a closed stroke at u = 0 (shape and channels unchanged: the seam anchor is repeated). */
export function openAtStart(s: Stroke): Stroke {
  if (!s.curve.closed) return s;
  const src = isNurbsCurve(s.curve) ? withPath(s, strokePath(s)) : s;
  const p = strokePath(src);
  const pts = [...p.points, ...p.points.slice(0, 9)];
  const out = withPath(s, { closed: false, points: pts });
  if (s.curve.pointTypes) out.curve.pointTypes = [...s.curve.pointTypes, s.curve.pointTypes[0] ?? 'smooth'];
  if (Array.isArray(s.normals)) out.normals = [...(s.normals as number[]), ...(s.normals as number[]).slice(0, 3)];
  return out;
}

/**
 * The part of a stroke between u = a and u = b as its own stroke (curve cut with de Casteljau,
 * channel curves sliced and remapped to 0..1, raw recording split). Keeps the source id.
 */
export function strokePiece(s: Stroke, a: number, b: number): Stroke {
  let cur = openAtStart(s);
  if (b < 0.999) {
    const parts = cutStroke(cur, b);
    if (parts && parts.length === 2) cur = parts[0];
  } else b = 1;
  if (a > 0.001) {
    const parts = cutStroke(cur, a / b);
    if (parts && parts.length === 2) cur = parts[1];
  }
  const out = clone(cur);
  out.id = s.id;
  // per-anchor surface normals: the anchor count changed; normals are the same along a plane, so
  // resample them by nearest index (the tool recomputes them from the surface when it can)
  if (Array.isArray(s.normals)) {
    const src = s.normals as number[];
    const m = src.length / 3;
    const n = anchorCount(strokePath(out));
    const nn: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = Math.min(m - 1, Math.round(((a + ((b - a) * i) / Math.max(1, n - 1)) * (m - 1))));
      nn.push(src[j * 3], src[j * 3 + 1], src[j * 3 + 2]);
    }
    out.normals = nn;
  }
  return out;
}

/**
 * Cut-erase: the strokes that remain after removing `covered` from `s`. The first piece keeps the
 * stroke's id; the others get new ids. Returns null when nothing is covered (stroke unchanged), [] when
 * the whole stroke is erased.
 */
export function cutErase(s: Stroke, covered: Interval[], minLength = 0.002, makeId: () => string = () => newId('k')): Stroke[] | null {
  const merged = mergeIntervals(covered).filter(([a, b]) => b > a);
  if (!merged.length) return null;
  const kept = keptIntervals(merged, minLength);
  if (kept.length === 1 && kept[0][0] <= 1e-9 && kept[0][1] >= 1 - 1e-9) return null;
  return kept.map(([a, b], i) => {
    const piece = strokePiece(s, a, b);
    if (i > 0) piece.id = makeId();
    return piece;
  });
}

// ---------------------------------------------------------------------------- soft erase

/** Grid resolution of the soft-erase mask along the stroke. */
export const MASK_SIZE = 129;

/**
 * Accumulate eraser coverage (0..1, max) per mask cell from a capsule over the outline. Smooth
 * falloff: full inside `r * hardness`, zero at `r`.
 */
export function accumulateMask(mask: Float32Array, outline: ArrayLike<number>, c: Capsule, hardness = 0.5): boolean {
  const n = Math.floor(outline.length / 3);
  if (n < 1) return false;
  let changed = false;
  const inner = c.r * Math.min(0.999, Math.max(0, hardness));
  for (let m = 0; m < mask.length; m++) {
    const f = (m / (mask.length - 1)) * (n - 1);
    const i = Math.min(n - 2, Math.floor(f));
    const t = n > 1 ? f - i : 0;
    const x = n > 1 ? outline[i * 3] + (outline[i * 3 + 3] - outline[i * 3]) * t : outline[0];
    const y = n > 1 ? outline[i * 3 + 1] + (outline[i * 3 + 4] - outline[i * 3 + 1]) * t : outline[1];
    const d = capsuleDist(c, x, y);
    if (d >= c.r) continue;
    const w = d <= inner ? 1 : smooth(1 - (d - inner) / (c.r - inner));
    if (w > mask[m]) {
      mask[m] = w;
      changed = true;
    }
  }
  return changed;
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * New opacity curve: original opacity x (1 - strength x mask). Fitted back to a compact Curve1D
 * (tolerance in opacity units, linear interpolation). Only the opacity channel changes.
 */
export function softEraseOpacity(original: Curve1D | undefined, mask: Float32Array, strength: number, tolerance = 0.004): Curve1D {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let m = 0; m < mask.length; m++) {
    const u = m / (mask.length - 1);
    const o = original && original.keys.length ? evaluateCurve1D(original, u) : 1;
    xs.push(u);
    ys.push(Math.max(0, o * (1 - Math.min(1, strength) * mask[m])));
  }
  const fitted = fitCurve1D(xs, ys, tolerance);
  // linear between the fitted keys: RDP measured the error against straight lines
  return { keys: fitted.keys, interp: 'linear' };
}
