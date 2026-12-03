/**
 * Blending strokes through a chain of keys (tweens) or targets (morphs). Pure maths.
 *
 * A segment is evaluated between node 1 and node 2, with the nodes before (0) and after (3) used for
 * the tangents (tween/timing rules in curves/tweenTiming.ts). Every node is a stroke shape (curve,
 * channels, colour, dot width, draw-on head) placed in the segment's base space by a 4x4 matrix
 * (strokes on different surfaces blend in world space, re-expressed in the base stroke's space).
 * Points correspond by normalised arc length through `ParamMap`s (curves/tweenMatch.ts). The number of
 * samples adapts to the more detailed of the two strokes.
 *
 * Virtual nodes stand in for a missing partner: 'fade' (same shape, opacity 0), 'grow' (collapsed to
 * the partner's centroid, width 0), 'reveal' (same shape, draw-on head 0).
 */
import { evaluateCurve1D, resolveSlopes, type Curve1D } from '../../curves/curve1d';
import { rgbaToOklab, oklabToRgba } from '../../curves/keyframes';
import { strokeArcTable } from '../../curves/nurbsStroke';
import { catmullRomPath } from '../../curves/resample';
import { evalMap, invertMap, matchShapes, type ParamMap, type ShapeSamples, IDENTITY_MAP } from '../../curves/tweenMatch';
import { interpolateSegment, unwrapAngle, unwrapDegrees, type SegmentTimes, type TweenKeySide } from '../../curves/tweenTiming';
import type { Vec3 } from '../../curves/vec3';
import { channelNeutral } from '../channels';
import type { RGBA, StrokeCurve } from '../types';
import type { MissingMode } from './types';

/** The parts of a stroke a tween reads. */
export interface ShapeLike {
  curve: StrokeCurve;
  channels: Record<string, Curve1D>;
  color: RGBA;
  dotWidth?: unknown;
  reveal?: unknown;
}

export interface ChainNode {
  shape: ShapeLike;
  /** Column-major 4x4: node space -> segment base space (null = same space). */
  toBase?: ArrayLike<number> | null;
  /** Stand-in for a missing partner, derived from `shape` (the partner). */
  virtual?: MissingMode;
}

// ------------------------------------------------------------------ shape sampling (cached)

const shapeCache = new WeakMap<object, { sig: number; samples: ShapeSamples; anchors: number }>();

export function curveSignature(c: StrokeCurve): number {
  let h = c.points.length * 31 + (c.closed ? 7 : 3);
  const p = c.points;
  for (let i = 0; i < p.length; i++) h = (h * 1.0000001 + p[i] * (1 + (i % 17))) % 1e12;
  const cv = c.nurbs?.cvs;
  if (cv) for (let i = 0; i < cv.length; i++) h = (h * 1.0000001 + cv[i] * (3 + (i % 13))) % 1e12;
  return h;
}

/** Dense evenly spaced samples of a stroke curve (closed: last = first). Cached per curve object. */
export function shapeSamples(curve: StrokeCurve): { samples: ShapeSamples; anchors: number } {
  const sig = curveSignature(curve);
  const hit = shapeCache.get(curve);
  if (hit && hit.sig === sig) return hit;
  const table = strokeArcTable(curve);
  const n = Math.min(1024, Math.max(64, Math.ceil(table.total / 1.5) + 1));
  const r = table.resample(n);
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i++) pts.push([r.positions[i * 3], r.positions[i * 3 + 1], r.positions[i * 3 + 2]]);
  const entry = { sig, samples: { pts, closed: curve.closed, length: table.total }, anchors: Math.max(2, curve.count || curve.points.length / 9) };
  shapeCache.set(curve, entry);
  return entry;
}

// ------------------------------------------------------------------ correspondence (cached)

const matchCache = new Map<string, ParamMap>();

/** Correspondence A -> B (auto direction unless forced). Cached by both curve signatures. */
export function correspondence(a: StrokeCurve, b: StrokeCurve, reverse: boolean | undefined, matchCorners: boolean): ParamMap {
  const key = `${curveSignature(a)}|${curveSignature(b)}|${reverse ?? 'a'}|${matchCorners ? 1 : 0}`;
  let m = matchCache.get(key);
  if (!m) {
    if (matchCache.size > 4000) matchCache.clear();
    m = matchShapes(shapeSamples(a).samples, shapeSamples(b).samples, { reverse, matchCorners }).map;
    matchCache.set(key, m);
  }
  return m;
}

// ------------------------------------------------------------------ small helpers

function xform(m: ArrayLike<number> | null | undefined, p: Vec3): Vec3 {
  if (!m) return p;
  const [x, y, z] = p;
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

function pointAt(s: ShapeSamples, u: number): Vec3 {
  const n = s.pts.length;
  const x = Math.min(1, Math.max(0, u)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  const f = x - i;
  const a = s.pts[i], b = s.pts[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

function centroidOf(s: ShapeSamples): Vec3 {
  const c: Vec3 = [0, 0, 0];
  const n = s.closed ? s.pts.length - 1 : s.pts.length;
  for (let i = 0; i < n; i++) {
    c[0] += s.pts[i][0];
    c[1] += s.pts[i][1];
    c[2] += s.pts[i][2];
  }
  return [c[0] / Math.max(1, n), c[1] / Math.max(1, n), c[2] / Math.max(1, n)];
}

const slopeCache = new WeakMap<Curve1D, ReturnType<typeof resolveSlopes>>();
function channelValue(ch: Record<string, Curve1D>, id: string, u: number): number {
  const c = ch[id];
  if (!c || !c.keys?.length) return channelNeutral(id);
  let s = slopeCache.get(c);
  if (!s) slopeCache.set(c, (s = resolveSlopes(c.keys)));
  return evaluateCurve1D(c, u, s);
}

export function revealHead(shape: { reveal?: unknown }): number | undefined {
  const r = shape.reveal as { head?: number } | undefined;
  if (!r || typeof r !== 'object') return undefined;
  return typeof r.head === 'number' ? r.head : 1;
}

// ------------------------------------------------------------------ segment blend

export interface SegmentSpec {
  nodes: [ChainNode | undefined, ChainNode, ChainNode, ChainNode | undefined];
  /** Maps between consecutive nodes' arc-length parameters: 0->1, 1->2, 2->3. */
  maps: [ParamMap | undefined, ParamMap, ParamMap | undefined];
  times: SegmentTimes;
  k1out: TweenKeySide;
  k2in: TweenKeySide;
  /** Progress within the segment (0..1, after timing curve). */
  s: number;
  /** Circular arcs about this pivot (base space) instead of straight lines. */
  pivot?: Vec3 | null;
  /** Sample count override. */
  samples?: number;
}

export interface BlendResult {
  points: Vec3[];
  closed: boolean;
  channels: Record<string, Curve1D>;
  color: RGBA;
  dotWidth?: number;
  /** Draw-on head when any node has draw-on (or a 'reveal' stand-in). */
  revealHead?: number;
}

export function sampleCountFor(a: ShapeLike, b: ShapeLike): number {
  const sa = shapeSamples(a.curve), sb = shapeSamples(b.curve);
  const byLen = Math.ceil(Math.max(sa.samples.length, sb.samples.length) / 3) + 1;
  const byAnchors = 6 * Math.max(sa.anchors, sb.anchors) + 1;
  return Math.min(256, Math.max(16, Math.max(byLen, byAnchors)));
}

/** Evaluate one in-between of a segment. */
export function blendSegment(spec: SegmentSpec): BlendResult {
  const [n0, n1, n2, n3] = spec.nodes;
  const [m01, m12, m23] = spec.maps;
  const t = spec.times;
  const s = spec.s;
  const closed = n1.shape.curve.closed && n2.shape.curve.closed;
  const N = spec.samples ?? sampleCountFor(n1.shape, n2.shape);
  const inv01 = n0 && m01 ? invertMap(m01) : undefined;
  const nodes = [n0, n1, n2, n3];
  const shapes = nodes.map((n) => (n ? shapeSamples(n.shape.curve).samples : undefined));
  const cents = nodes.map((n, i) => (n?.virtual === 'grow' ? xform(n.toBase, centroidOf(shapes[i]!)) : undefined));
  const interp = (v0: number | undefined, v1: number, v2: number, v3: number | undefined) =>
    interpolateSegment({ v0, v1, v2, v3 }, t, spec.k1out, spec.k2in, s);

  const params: [number | undefined, number, number, number | undefined][] = [];
  const points: Vec3[] = [];
  const pivot = spec.pivot ?? null;
  for (let j = 0; j < N; j++) {
    const u1 = closed ? j / (N - 1) : j / (N - 1);
    const u2 = evalMap(m12, u1);
    const u0 = inv01 ? evalMap(inv01, u1) : undefined;
    const u3 = n3 && m23 ? evalMap(m23, u2) : undefined;
    params.push([u0, u1, u2, u3]);
    const us = [u0, u1, u2, u3];
    const P = nodes.map((n, i) => (n ? cents[i] ?? xform(n.toBase, pointAt(shapes[i]!, us[i]!)) : undefined));
    if (pivot) {
      // polar about the pivot (xy), z straight
      const pol = P.map((p) => (p ? { a: Math.atan2(p[1] - pivot[1], p[0] - pivot[0]), r: Math.hypot(p[0] - pivot[0], p[1] - pivot[1]), z: p[2] } : undefined));
      const a1 = pol[1]!.a;
      const a2 = unwrapAngle(a1, pol[2]!.a);
      const a0 = pol[0] ? unwrapAngle(a1, pol[0].a) : undefined;
      const a3 = pol[3] ? unwrapAngle(a2, pol[3].a) : undefined;
      const a = interp(a0, a1, a2, a3);
      const r = interp(pol[0]?.r, pol[1]!.r, pol[2]!.r, pol[3]?.r);
      const z = interp(pol[0]?.z, pol[1]!.z, pol[2]!.z, pol[3]?.z);
      points.push([pivot[0] + r * Math.cos(a), pivot[1] + r * Math.sin(a), z]);
    } else {
      points.push([
        interp(P[0]?.[0], P[1]![0], P[2]![0], P[3]?.[0]),
        interp(P[0]?.[1], P[1]![1], P[2]![1], P[3]?.[1]),
        interp(P[0]?.[2], P[1]![2], P[2]![2], P[3]?.[2]),
      ]);
    }
  }
  if (closed && N > 1) points[N - 1] = points[0];

  // output arc-length parameter of each sample (channels live on normalised arc length)
  const cum = [0];
  for (let j = 1; j < N; j++) cum.push(cum[j - 1] + Math.hypot(points[j][0] - points[j - 1][0], points[j][1] - points[j - 1][1], points[j][2] - points[j - 1][2]));
  const total = cum[N - 1];
  const xs = cum.map((c, j) => (total > 1e-9 ? c / total : j / Math.max(1, N - 1)));

  // channels: union of what the real nodes carry
  const ids = new Set<string>();
  for (const n of nodes) if (n) for (const id of Object.keys(n.shape.channels ?? {})) ids.add(id);
  const fadeOf = (n: ChainNode | undefined) => (n ? (n.virtual === 'fade' ? 0 : 1) : undefined);
  const growOf = (n: ChainNode | undefined) => (n ? (n.virtual === 'grow' ? 0 : 1) : undefined);
  const fade = interp(fadeOf(n0), fadeOf(n1)!, fadeOf(n2)!, fadeOf(n3));
  const grow = interp(growOf(n0), growOf(n1)!, growOf(n2)!, growOf(n3));
  if (fade < 1) ids.add('opacity');
  if (grow < 1) ids.add('width');
  const channels: Record<string, Curve1D> = {};
  for (const id of ids) {
    const ys: number[] = [];
    for (let j = 0; j < N; j++) {
      const us = params[j];
      const val = (i: number) => (nodes[i] ? channelValue(nodes[i]!.shape.channels ?? {}, id, us[i]!) : undefined);
      let v0 = val(0), v1 = val(1)!, v2 = val(2)!, v3 = val(3);
      if (id === 'hue') {
        v2 = unwrapDegrees(v1, v2);
        if (v0 !== undefined) v0 = unwrapDegrees(v1, v0);
        if (v3 !== undefined) v3 = unwrapDegrees(v2, v3);
      }
      let y = interp(v0, v1, v2, v3);
      if (id === 'opacity') y *= Math.min(1, Math.max(0, fade));
      if (id === 'width') y *= Math.max(0, grow);
      ys.push(y);
    }
    channels[id] = toCurve(xs, ys);
  }

  // base colour in Oklab
  const labs = nodes.map((n) => (n ? rgbaToOklab(n.shape.color ?? [0, 0, 0, 1]) : undefined));
  const lab = [0, 1, 2, 3].map((c) => interp(labs[0]?.[c], labs[1]![c], labs[2]![c], labs[3]?.[c]));
  const rgba = oklabToRgba(lab).map((v) => Math.min(1, Math.max(0, v))) as RGBA;

  const dw = nodes.map((n) => (n && typeof n.shape.dotWidth === 'number' ? (n.shape.dotWidth as number) : undefined));
  const dotWidth = dw[1] !== undefined && dw[2] !== undefined ? interp(dw[0], dw[1], dw[2], dw[3]) : dw[1] ?? dw[2];

  const heads = nodes.map((n) => (n ? (n.virtual === 'reveal' ? 0 : revealHead(n.shape)) : undefined));
  const anyReveal = heads.some((h, i) => nodes[i] && (h !== undefined));
  let head: number | undefined;
  if (anyReveal) {
    const h = (i: number) => (nodes[i] ? heads[i] ?? 1 : undefined);
    head = Math.min(1, Math.max(0, interp(h(0), h(1)!, h(2)!, h(3))));
  }
  return { points, closed, channels, color: rgba, dotWidth, revealHead: head };
}

/** Channel curve through samples; constant runs collapse to two keys. Linear (no overshoot). */
function toCurve(xs: number[], ys: number[]): Curve1D {
  let min = Infinity, max = -Infinity;
  for (const y of ys) {
    if (y < min) min = y;
    if (y > max) max = y;
  }
  if (max - min < 1e-6 * (1 + Math.abs(max))) return { keys: [[0, ys[0]], [1, ys[0]]], interp: 'linear' };
  const keys: [number, number][] = [];
  for (let j = 0; j < xs.length; j++) {
    if (keys.length && xs[j] - keys[keys.length - 1][0] < 1e-6) continue;
    keys.push([xs[j], ys[j]]);
  }
  if (keys[keys.length - 1][0] < 1) keys.push([1, ys[ys.length - 1]]);
  return { keys, interp: 'linear' };
}

/** Bezier curve data through the blended points (Catmull-Rom handles). */
export function curveFromPoints(points: readonly Vec3[], closed: boolean): StrokeCurve {
  const pts = closed && points.length > 2 ? points.slice(0, points.length - 1) : points.slice();
  const path = catmullRomPath(pts, closed && pts.length > 2);
  return { type: 'bezier', closed: path.closed, count: path.points.length / 9, points: path.points };
}

/** A two-key blend (generate in-betweens): straight blend, s already spaced. */
export function blendTwo(a: ShapeLike, b: ShapeLike, s: number, opts: { reverse?: boolean; matchCorners?: boolean; toBaseB?: ArrayLike<number> | null; channels?: boolean } = {}): BlendResult {
  const map = correspondence(a.curve, b.curve, opts.reverse, opts.matchCorners !== false);
  const lin: TweenKeySide = { type: 'linear' };
  const r = blendSegment({
    nodes: [undefined, { shape: a }, { shape: b, toBase: opts.toBaseB ?? null }, undefined],
    maps: [undefined, map, undefined],
    times: { t1: 0, t2: 1 },
    k1out: lin,
    k2in: lin,
    s,
  });
  if (opts.channels === false) {
    // keep A's channels
    r.channels = { ...a.channels };
  }
  return r;
}

export { IDENTITY_MAP };
