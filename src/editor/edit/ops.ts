/**
 * Pure stroke editing operations (no DOM, no store): each takes strokes and returns new strokes.
 * Commands in commands.ts wrap them for undo. "Points" means Bezier anchors or NURBS CVs
 * (whichever the stroke's curve type edits).
 */
import { clone, type PenSample, type Stroke } from '../../core';
import { buildArcLengthTable, paramAtLength } from '../../curves/arcLength';
import {
  type BezierPath, anchorCount, cubicPoint, getAnchor, getHandleIn, getHandleOut, segmentControls, segmentCount,
} from '../../curves/bezier';
import { type Curve1D, evaluateCurve1D } from '../../curves/curve1d';
import { fitBezierPath } from '../../curves/fit';
import {
  type NurbsCurve, bezierToNurbs, closestParam, cvCount, editableCvCount, getCv, insertKnot, nurbsDomain, nurbsToBezier,
  refitNurbs, reverseNurbs, sampleNurbs, setCv, setNurbsDegree, moveCurvePoint, periodicNurbs, bezierToSmoothNurbs,
} from '../../curves/nurbs';
import { isNurbsCurve, withBezier, withNurbs } from '../../curves/nurbsStroke';
import {
  adaptivePath, byTimePath, concatCurves1D, densePath, evenPath, rawPositions, reduceWithTolerance, reduceTolerance,
  restoreRawPath, reverseCurve1D, sliceCurve1D, smoothPath, deviation,
} from '../../curves/resample';
import { type Vec3, add, distance, normalize, scale, sub } from '../../curves/vec3';
import { channelNeutral } from '../../core/channels';

export type PointType = 'smooth' | 'symmetric' | 'corner';

// ---------------------------------------------------------------------------- access

export const strokePath = (s: Stroke): BezierPath => ({ closed: s.curve.closed, points: s.curve.points });

export function withPath(s: Stroke, path: BezierPath): Stroke {
  const out = clone(s);
  out.curve = withBezier(out.curve, path);
  const n = anchorCount(path);
  if (s.curve.pointTypes && s.curve.pointTypes.length !== n) delete out.curve.pointTypes;
  return out;
}

export function withNurbsCurve(s: Stroke, n: NurbsCurve): Stroke {
  const out = clone(s);
  out.curve = withNurbs(out.curve, n);
  delete out.curve.pointTypes;
  return out;
}

/** Editable points: Bezier anchors or NURBS CVs (wrapped duplicates excluded). */
export function editPoints(s: Stroke): Vec3[] {
  if (isNurbsCurve(s.curve)) {
    const n = s.curve.nurbs;
    const out: Vec3[] = [];
    for (let i = 0; i < editableCvCount(n); i++) out.push(getCv(n, i));
    return out;
  }
  const p = strokePath(s);
  const out: Vec3[] = [];
  for (let i = 0; i < anchorCount(p); i++) out.push(getAnchor(p, i));
  return out;
}

export const pointCount = (s: Stroke) => (isNurbsCurve(s.curve) ? editableCvCount(s.curve.nurbs) : anchorCount(strokePath(s)));

/** A point transform: maps a point to its new position. */
export type PointFn = (p: Vec3) => Vec3;

/**
 * Move points with weights (1 = fully, 0 = not at all; soft selection gives fractions).
 * Bezier handles are transformed with their anchor, so rotate/scale act on them too.
 */
export function transformPoints(s: Stroke, weights: ReadonlyMap<number, number>, fn: PointFn): Stroke {
  const blend = (p: Vec3, w: number): Vec3 => {
    const q = fn(p);
    return [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w, p[2] + (q[2] - p[2]) * w];
  };
  if (isNurbsCurve(s.curve)) {
    const n = clone(s.curve.nurbs);
    for (const [i, w] of weights) if (w > 0 && i < editableCvCount(n)) setCv(n, i, blend(getCv(n, i), w));
    return withNurbsCurve(s, n);
  }
  const out = clone(s);
  const pts = out.curve.points;
  for (const [i, w] of weights) {
    if (w <= 0) continue;
    for (const o of [0, 3, 6]) {
      const b = i * 9 + o;
      if (b + 2 >= pts.length) continue;
      const v = blend([pts[b], pts[b + 1], pts[b + 2]], w);
      pts[b] = v[0];
      pts[b + 1] = v[1];
      pts[b + 2] = v[2];
    }
  }
  return out;
}

/** Transform the whole stroke (all points, handles included). */
export function transformStroke(s: Stroke, fn: PointFn): Stroke {
  const w = new Map<number, number>();
  for (let i = 0; i < pointCount(s); i++) w.set(i, 1);
  if (isNurbsCurve(s.curve)) {
    const n = clone(s.curve.nurbs);
    for (let i = 0; i < cvCount(n); i++) {
      const v = fn(getCv(n, i));
      n.cvs[i * 3] = v[0];
      n.cvs[i * 3 + 1] = v[1];
      n.cvs[i * 3 + 2] = v[2];
    }
    return withNurbsCurve(s, n);
  }
  return transformPoints(s, w, fn);
}

// ---------------------------------------------------------------------------- arc positions

/** Normalised arc-length position (0..1) of each editable point along the stroke. */
export function pointArcPositions(s: Stroke): number[] {
  if (isNurbsCurve(s.curve)) {
    const n = s.curve.nurbs;
    const [a, b] = nurbsDomain(n);
    const N = 256;
    const lens = [0];
    let prev = sampleNurbs(n, 0).position;
    for (let i = 1; i <= N; i++) {
      const q = sampleNurbs(n, i / N).position;
      lens.push(lens[i - 1] + distance(q, prev));
      prev = q;
    }
    const total = lens[N] || 1;
    const out: number[] = [];
    for (let i = 0; i < editableCvCount(n); i++) {
      // CVs are off the curve: use the closest curve point
      const t = closestParam(n, getCv(n, i), 64);
      out.push(lens[Math.round(((t - a) / (b - a || 1)) * N)] / total);
    }
    return out;
  }
  const p = strokePath(s);
  const segs = segmentCount(p);
  const table = buildArcLengthTable(p, 32);
  const out: number[] = [];
  for (let i = 0; i < anchorCount(p); i++) {
    if (!segs || table.total <= 0) {
      out.push(0);
      continue;
    }
    const idx = Math.min(table.lengths.length - 1, i * 32);
    out.push(i >= segs && !p.closed ? 1 : table.lengths[idx] / table.total);
  }
  return out;
}

// ---------------------------------------------------------------------------- handles

/** Move a Bezier handle (side 'in' | 'out') respecting the anchor's point type. */
export function moveHandle(s: Stroke, i: number, side: 'in' | 'out', pos: Vec3): Stroke {
  const out = clone(s);
  const pts = out.curve.points;
  const type = (s.curve.pointTypes?.[i] ?? 'smooth') as PointType;
  const a: Vec3 = [pts[i * 9], pts[i * 9 + 1], pts[i * 9 + 2]];
  const own = side === 'in' ? 3 : 6, other = side === 'in' ? 6 : 3;
  pts.splice(i * 9 + own, 3, ...pos);
  if (type !== 'corner') {
    const dir = normalize(sub(a, pos), [0, 0, 0]);
    const oldOther: Vec3 = [pts[i * 9 + other], pts[i * 9 + other + 1], pts[i * 9 + other + 2]];
    const len = type === 'symmetric' ? distance(a, pos) : distance(a, oldOther);
    pts.splice(i * 9 + other, 3, ...add(a, scale(dir, len)));
  }
  return out;
}

export function setPointType(s: Stroke, indices: Iterable<number>, type: PointType): Stroke {
  const out = clone(s);
  const n = anchorCount(strokePath(s));
  const types = [...(out.curve.pointTypes ?? new Array(n).fill('smooth'))];
  while (types.length < n) types.push('smooth');
  const pts = out.curve.points;
  for (const i of indices) {
    if (i >= n) continue;
    types[i] = type;
    if (type === 'corner') continue;
    const a: Vec3 = [pts[i * 9], pts[i * 9 + 1], pts[i * 9 + 2]];
    const hin: Vec3 = [pts[i * 9 + 3], pts[i * 9 + 4], pts[i * 9 + 5]];
    const hout: Vec3 = [pts[i * 9 + 6], pts[i * 9 + 7], pts[i * 9 + 8]];
    let li = distance(a, hin), lo = distance(a, hout);
    const dir = normalize(sub(hout, hin), normalize(sub(hout, a)));
    if (type === 'symmetric') li = lo = (li + lo) / 2;
    if (li < 1e-6 && lo < 1e-6) continue;
    pts.splice(i * 9 + 3, 6, ...sub(a, scale(dir, li)), ...add(a, scale(dir, lo)));
  }
  out.curve.pointTypes = types;
  return out;
}

// ---------------------------------------------------------------------------- insert / delete

/** Insert a point at normalised arc length u (shape preserved: de Casteljau / knot insertion). */
export function insertPointAt(s: Stroke, u: number): Stroke {
  if (isNurbsCurve(s.curve)) {
    const n = s.curve.nurbs;
    const target = densePointAt(s, u);
    const t = closestParam(n, target);
    return withNurbsCurve(s, insertKnot(n, t));
  }
  const p = strokePath(s);
  const segs = segmentCount(p);
  if (!segs) return s;
  const table = buildArcLengthTable(p, 64);
  const x = paramAtLength(table, u * table.total) * segs;
  const i = Math.min(segs - 1, Math.floor(x));
  const t = x - i;
  if (t < 1e-4 || t > 1 - 1e-4) return s;
  const [p0, p1, p2, p3] = segmentControls(p, i);
  const lerp = (a: Vec3, b: Vec3): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const a = lerp(p0, p1), b = lerp(p1, p2), c = lerp(p2, p3);
  const d = lerp(a, b), e = lerp(b, c);
  const m = lerp(d, e);
  const pts = [...p.points];
  const n = anchorCount(p);
  const j = (i + 1) % n;
  pts.splice(i * 9 + 6, 3, ...a);
  pts.splice(j * 9 + 3, 3, ...c);
  pts.splice((i + 1) * 9, 0, ...m, ...d, ...e);
  const out = withPath(s, { closed: p.closed, points: pts });
  if (s.curve.pointTypes) {
    out.curve.pointTypes = [...s.curve.pointTypes];
    out.curve.pointTypes.splice(i + 1, 0, 'smooth');
  }
  return out;
}

function densePointAt(s: Stroke, u: number): Vec3 {
  const p = strokePath(s);
  const table = buildArcLengthTable(p, 32);
  const segs = segmentCount(p);
  const x = paramAtLength(table, u * table.total) * segs;
  const i = Math.min(segs - 1, Math.floor(x));
  return cubicPoint(segmentControls(p, i), x - i);
}

/** Delete points; the curve between the remaining neighbours is refitted to the old shape. */
export function deletePoints(s: Stroke, indices: ReadonlySet<number>): Stroke | null {
  const count = pointCount(s);
  const keep = [...Array(count).keys()].filter((i) => !indices.has(i));
  if (keep.length < 2) return null;
  if (isNurbsCurve(s.curve)) {
    const n = s.curve.nurbs;
    return withNurbsCurve(s, refitNurbs(n, keep.length + (n.closed ? 1 : 0), Math.min(n.degree, keep.length - 1)));
  }
  const p = strokePath(s);
  const pts: number[] = [];
  const types: string[] = [];
  const kept = keep.map((i) => ({ i, a: getAnchor(p, i), hin: getHandleIn(p, i), hout: getHandleOut(p, i) }));
  for (let k = 0; k < kept.length; k++) {
    pts.push(...kept[k].a, ...kept[k].hin, ...kept[k].hout);
    types.push(s.curve.pointTypes?.[kept[k].i] ?? 'smooth');
  }
  const segOf = (k: number) => {
    const from = kept[k].i, to = kept[(k + 1) % kept.length].i;
    return { from, to };
  };
  const segN = p.closed ? kept.length : kept.length - 1;
  for (let k = 0; k < segN; k++) {
    const { from, to } = segOf(k);
    const span = (to - from + count) % count || count;
    if (span === 1) continue; // neighbours: segment unchanged
    // dense samples of the old curve between the two kept anchors
    const dense: Vec3[] = [];
    for (let q = 0; q < span; q++) {
      const c = segmentControls(p, (from + q) % count);
      for (let t = 0; t < 16; t++) dense.push(cubicPoint(c, t / 16));
    }
    dense.push(getAnchor(p, to));
    const fit = fitBezierPath(dense, { tolerance: 1e9, cornerAngleDeg: 180 });
    const seg = fit.segments[0];
    if (!seg) continue;
    const k2 = (k + 1) % kept.length;
    pts.splice(k * 9 + 6, 3, ...seg[1]);
    pts.splice(k2 * 9 + 3, 3, ...seg[2]);
  }
  const out = withPath(s, { closed: p.closed, points: pts });
  if (s.curve.pointTypes) out.curve.pointTypes = types;
  return out;
}

// ---------------------------------------------------------------------------- cut / join / close / reverse

/** Split a stroke at normalised arc length u. Channels and raw recording are split too. */
export function cutStroke(s: Stroke, u: number): Stroke[] | null {
  if (u <= 0.001 || u >= 0.999) return null;
  const src = isNurbsCurve(s.curve) ? withPath(s, strokePath(s)) : s;
  const withPoint = insertPointAt(src, u);
  const p = strokePath(withPoint);
  // the anchor nearest u is the cut point
  const arcs = pointArcPositions(withPoint);
  let cut = 1, best = Infinity;
  arcs.forEach((a, i) => {
    if (Math.abs(a - u) < best) {
      best = Math.abs(a - u);
      cut = i;
    }
  });
  const n = anchorCount(p);
  if (p.closed) {
    // cutting a closed stroke opens it at the cut: one stroke
    const rotated: number[] = [];
    for (let k = 0; k <= n; k++) rotated.push(...p.points.slice(((cut + k) % n) * 9, ((cut + k) % n) * 9 + 9));
    return [withPath(s, { closed: false, points: rotated })];
  }
  const first = p.points.slice(0, (cut + 1) * 9);
  const second = p.points.slice(cut * 9);
  const a = withPath(s, { closed: false, points: first });
  const b = withPath(s, { closed: false, points: second });
  b.id = `${s.id}_b`;
  a.channels = Object.fromEntries(Object.entries(s.channels ?? {}).map(([k, c]) => [k, sliceCurve1D(c, 0, u)]));
  b.channels = Object.fromEntries(Object.entries(s.channels ?? {}).map(([k, c]) => [k, sliceCurve1D(c, u, 1)]));
  if (s.raw) {
    const { points } = rawPositions(s.raw);
    const cutPt = getAnchor(p, cut);
    let ri = 0, rd = Infinity;
    points.forEach((q, i) => {
      const d = distance(q, cutPt);
      if (d < rd) {
        rd = d;
        ri = i;
      }
    });
    const stride = s.raw.data.length / Math.max(1, s.raw.count);
    a.raw = { ...s.raw, count: ri + 1, data: s.raw.data.slice(0, (ri + 1) * stride) };
    b.raw = { ...s.raw, count: s.raw.count - ri, data: s.raw.data.slice(ri * stride) };
  }
  return [a, b];
}

/** Join b onto a (ends matched by proximity). Channels are joined by length share. */
export function joinStrokes(a: Stroke, b: Stroke): Stroke {
  let pa = strokePath(isNurbsCurve(a.curve) ? withPath(a, strokePath(a)) : a);
  let pb = strokePath(isNurbsCurve(b.curve) ? withPath(b, strokePath(b)) : b);
  let ca = a.channels ?? {}, cb = b.channels ?? {};
  const aStart = getAnchor(pa, 0), aEnd = getAnchor(pa, anchorCount(pa) - 1);
  const bStart = getAnchor(pb, 0), bEnd = getAnchor(pb, anchorCount(pb) - 1);
  const opts = [
    { d: distance(aEnd, bStart), ra: false, rb: false },
    { d: distance(aEnd, bEnd), ra: false, rb: true },
    { d: distance(aStart, bStart), ra: true, rb: false },
    { d: distance(aStart, bEnd), ra: true, rb: true },
  ].sort((x, y) => x.d - y.d)[0];
  if (opts.ra) {
    pa = reversePath(pa);
    ca = Object.fromEntries(Object.entries(ca).map(([k, c]) => [k, reverseCurve1D(c)]));
  }
  if (opts.rb) {
    pb = reversePath(pb);
    cb = Object.fromEntries(Object.entries(cb).map(([k, c]) => [k, reverseCurve1D(c)]));
  }
  const la = buildArcLengthTable(pa, 16).total, lb = buildArcLengthTable(pb, 16).total;
  const pts = [...pa.points];
  const nA = anchorCount(pa);
  const end = getAnchor(pa, nA - 1), start = getAnchor(pb, 0);
  let gap = 0;
  if (distance(end, start) < 1e-3) {
    // merge the touching anchors: keep a's in handle, b's out handle
    pts.splice((nA - 1) * 9 + 6, 3, ...pb.points.slice(6, 9));
    pts.push(...pb.points.slice(9));
  } else {
    gap = distance(end, start);
    pts.splice((nA - 1) * 9 + 6, 3, ...add(end, scale(sub(start, end), 1 / 3)));
    const pbp = [...pb.points];
    pbp.splice(3, 3, ...add(start, scale(sub(end, start), 1 / 3)));
    pts.push(...pbp);
  }
  const total = la + lb + gap || 1;
  const out = withPath(a, { closed: false, points: pts });
  delete out.curve.pointTypes;
  const split = (la + gap / 2) / total;
  const ids = new Set([...Object.keys(ca), ...Object.keys(cb)]);
  out.channels = {};
  for (const id of ids) {
    const first = ca[id] ? sliceCurve1D(ca[id], 0, 1) : undefined;
    out.channels[id] = concatCurves1D(first, cb[id], split, channelNeutral(id));
  }
  if (a.raw && b.raw && a.raw.layout === b.raw.layout && !opts.ra && !opts.rb) {
    const stride = a.raw.data.length / Math.max(1, a.raw.count);
    const tIdx = (a.raw.layout ?? '').split(/\s+/).indexOf('t');
    const lastT = tIdx >= 0 ? a.raw.data[(a.raw.count - 1) * stride + tIdx] : 0;
    const bd = [...b.raw.data];
    if (tIdx >= 0) for (let i = 0; i < b.raw.count; i++) bd[i * stride + tIdx] += lastT + 8;
    out.raw = { ...a.raw, count: a.raw.count + b.raw.count, data: [...a.raw.data, ...bd] };
  } else delete out.raw;
  return out;
}

export function reversePath(p: BezierPath): BezierPath {
  const n = anchorCount(p);
  const pts: number[] = [];
  for (let i = n - 1; i >= 0; i--) pts.push(...getAnchor(p, i), ...getHandleOut(p, i), ...getHandleIn(p, i));
  return { closed: p.closed, points: pts };
}

export function reverseStroke(s: Stroke): Stroke {
  const out = isNurbsCurve(s.curve) ? withNurbsCurve(s, reverseNurbs(s.curve.nurbs)) : withPath(s, reversePath(strokePath(s)));
  if (s.curve.pointTypes) out.curve.pointTypes = [...s.curve.pointTypes].reverse();
  out.channels = Object.fromEntries(Object.entries(s.channels ?? {}).map(([k, c]) => [k, reverseCurve1D(c)]));
  // raw recording is never modified; remember that it now runs the other way
  if (s.raw) out.rawReversed = !s.rawReversed;
  return out;
}

export function setClosed(s: Stroke, closed: boolean): Stroke {
  if (s.curve.closed === closed) return s;
  if (isNurbsCurve(s.curve)) {
    const n = s.curve.nurbs;
    if (closed) {
      const pts: Vec3[] = [];
      for (let i = 0; i < editableCvCount(n); i++) pts.push(getCv(n, i));
      return withNurbsCurve(s, periodicNurbs(pts, n.degree));
    }
    const { path } = nurbsToBezier(n);
    return withNurbsCurve(s, bezierToNurbs(openAtSeam({ closed: true, points: path.points })));
  }
  const p = strokePath(s);
  if (closed) {
    const n = anchorCount(p);
    const pts = [...p.points];
    // smooth closing segment: handles a third of the way along the gap
    const a = getAnchor(p, n - 1), b = getAnchor(p, 0);
    if (distance(a, b) < 1e-3 && n > 2) {
      pts.splice(3, 3, ...getHandleIn(p, n - 1));
      pts.splice((n - 1) * 9, 9);
    } else {
      pts.splice((n - 1) * 9 + 6, 3, ...add(a, scale(sub(b, a), 1 / 3)));
      pts.splice(3, 3, ...add(b, scale(sub(a, b), 1 / 3)));
    }
    return withPath(s, { closed: true, points: pts });
  }
  return withPath(s, openAtSeam(p));
}

/** Open a closed path at anchor 0 (the seam point is duplicated at the end). */
function openAtSeam(p: BezierPath): BezierPath {
  if (!p.closed) return p;
  const pts = [...p.points, ...p.points.slice(0, 9)];
  return { closed: false, points: pts };
}

// ---------------------------------------------------------------------------- type switch

export type CurveKind = 'bezier' | 'nurbs' | 'nurbsSmooth';

/** Switch a stroke's curve type. 'nurbs' is exact; 'nurbsSmooth' refits with fewer CVs. */
export function convertStroke(s: Stroke, to: CurveKind, opts: { degree?: number; cvs?: number } = {}): Stroke {
  if (to === 'bezier') {
    if (!isNurbsCurve(s.curve)) return s;
    return withPath(s, nurbsToBezier(s.curve.nurbs).path);
  }
  const path = strokePath(s);
  if (to === 'nurbs') {
    const n = isNurbsCurve(s.curve) ? s.curve.nurbs : bezierToNurbs(path);
    return withNurbsCurve(s, opts.degree && opts.degree !== n.degree ? setNurbsDegree(n, opts.degree) : n);
  }
  const count = opts.cvs ?? Math.max(4, Math.ceil(anchorCount(path) * 1.2));
  return withNurbsCurve(s, bezierToSmoothNurbs(path, count, opts.degree ?? 3));
}

/** Edit-point mode for NURBS strokes: drag the curve point nearest `from` to `to`. */
export function dragCurvePoint(s: Stroke, from: Vec3, to: Vec3): Stroke {
  if (!isNurbsCurve(s.curve)) return s;
  const n = s.curve.nurbs;
  const t = closestParam(n, from);
  return withNurbsCurve(s, moveCurvePoint(n, t, to));
}

// ---------------------------------------------------------------------------- resample

export type ResampleMode = 'reduce' | 'smooth' | 'even' | 'adaptive' | 'time' | 'restore';

export interface ResampleParams {
  mode: ResampleMode;
  /** reduce: 0 (all points) .. 1 (very few). */
  amount: number;
  /** smooth */
  strength: number;
  iterations: number;
  pinEnds: boolean;
  /** even / adaptive: anchor count. 0 = keep current count. */
  count: number;
  /** even: spacing in units (used when > 0, overrides count). */
  spacing: number;
  /** by time: milliseconds per point. */
  intervalMs: number;
  cornerAngle: number;
}

export const defaultResampleParams = (): ResampleParams => ({
  mode: 'reduce', amount: 0.5, strength: 0.5, iterations: 2, pinEnds: true, count: 0, spacing: 0, intervalMs: 50, cornerAngle: 60,
});

export interface ResampleOutcome {
  stroke: Stroke;
  count: number;
  /** Max deviation from the raw recording (or the original curve without raw), units. */
  maxError: number;
}

/** Raw positions in curve direction (honours rawReversed). */
export function strokeRaw(s: Stroke): { points: Vec3[]; times: number[] } | null {
  if (!s.raw || !s.raw.count) return null;
  const r = rawPositions(s.raw);
  if (s.rawReversed) {
    r.points.reverse();
    const last = r.times[r.times.length - 1] ?? 0;
    r.times = r.times.reverse().map((t) => last - t);
  }
  return r;
}

export function resampleStroke(s: Stroke, prm: ResampleParams): ResampleOutcome {
  const path = strokePath(s);
  const raw = strokeRaw(s);
  const reference = raw && raw.points.length >= 2 ? raw.points : densePath(path, 256);
  let next: BezierPath;
  let err: number | null = null;
  const count = prm.count > 0 ? prm.count : anchorCount(path);
  switch (prm.mode) {
    case 'reduce': {
      const r = reduceWithTolerance(reference, reduceTolerance(reference, prm.amount), prm.cornerAngle);
      next = r.path;
      err = r.maxError;
      break;
    }
    case 'smooth':
      next = smoothPath(path, { strength: prm.strength, iterations: prm.iterations, pinEnds: prm.pinEnds });
      break;
    case 'even':
      next = evenPath(path, prm.spacing > 0 ? { spacing: prm.spacing } : { count });
      break;
    case 'adaptive':
      next = adaptivePath(path, count);
      break;
    case 'time':
      next = raw ? byTimePath(raw.points, raw.times, prm.intervalMs) : path;
      break;
    case 'restore':
      next = raw ? restoreRawPath(raw.points) : path;
      break;
  }
  if (path.closed && !next.closed && prm.mode !== 'reduce' && prm.mode !== 'time' && prm.mode !== 'restore') next = { ...next, closed: true };
  let out: Stroke;
  if (isNurbsCurve(s.curve)) out = withNurbsCurve(s, bezierToNurbs(next));
  else out = withPath(s, next);
  delete out.curve.pointTypes;
  const sub = reference.length > 400 ? reference.filter((_, i) => i % Math.ceil(reference.length / 400) === 0) : reference;
  return { stroke: out, count: anchorCount(next), maxError: err ?? deviation(sub, next) };
}

// ---------------------------------------------------------------------------- soft selection

export interface SoftSelection {
  enabled: boolean;
  /** Radius in units. */
  radius: number;
  /** 'along' the stroke or in 'space'. */
  mode: 'along' | 'space';
  /** Falloff over normalised distance 0 (selected) .. 1 (radius). */
  falloff: Curve1D;
}

export const defaultSoftSelection = (): SoftSelection => ({
  enabled: false, radius: 60, mode: 'along', falloff: { keys: [[0, 1, 0, 0], [1, 0, 0, 0]] },
});

/** Weights for every point of a stroke given its selected points. */
export function softWeights(s: Stroke, selected: ReadonlySet<number>, soft: SoftSelection): Map<number, number> {
  const w = new Map<number, number>();
  for (const i of selected) w.set(i, 1);
  if (!soft.enabled || soft.radius <= 0 || !selected.size) return w;
  const pts = editPoints(s);
  let along: number[] | null = null;
  if (soft.mode === 'along') {
    const arcs = pointArcPositions(s);
    const len = buildArcLengthTable(strokePath(s), 16).total;
    along = arcs.map((a) => a * len);
  }
  for (let i = 0; i < pts.length; i++) {
    if (selected.has(i)) continue;
    let d = Infinity;
    for (const j of selected) d = Math.min(d, along ? Math.abs(along[i] - along[j]) : distance(pts[i], pts[j]));
    if (d < soft.radius) {
      const v = Math.min(1, Math.max(0, evaluateCurve1D(soft.falloff, d / soft.radius)));
      if (v > 0) w.set(i, v);
    }
  }
  return w;
}

// ---------------------------------------------------------------------------- channels

/** Re-run dynamics input: pen samples from the raw recording. */
export function rawPenSamples(s: Stroke): PenSample[] {
  if (!s.raw) return [];
  const fields = (s.raw.layout ?? 'x y z pressure tiltX tiltY twist t').split(/\s+/);
  const stride = fields.length;
  const get = (i: number, f: string, d = 0) => {
    const k = fields.indexOf(f);
    return k >= 0 ? s.raw!.data[i * stride + k] : d;
  };
  const out: PenSample[] = [];
  for (let i = 0; i < s.raw.count; i++) {
    out.push({ x: get(i, 'x'), y: get(i, 'y'), z: get(i, 'z'), pressure: get(i, 'pressure', 0.5), tiltX: get(i, 'tiltX'), tiltY: get(i, 'tiltY'), twist: get(i, 'twist'), t: get(i, 't') });
  }
  if (s.rawReversed) {
    out.reverse();
    const last = out[0]?.t ?? 0;
    for (const p of out) p.t = last - p.t;
  }
  return out;
}

export { strokeRaw as rawOf };
