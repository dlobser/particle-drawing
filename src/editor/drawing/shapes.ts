/**
 * Shape helpers (pure): line, arc, ellipse and rectangle as exact Bezier paths in surface-local space,
 * and the ordinary Stroke they become (channel curves from synthetic pen samples with a pressure
 * profile preset, run through the brush's dynamics like a pen stroke).
 */
import { buildChannelCurves, type Brush, type Id, type PenSample, type RGBA, type Stroke } from '../../core';
import { resampleByArcLength } from '../../curves/arcLength';
import type { BezierPath } from '../../curves/bezier';
import { type Vec3, add, cross, distance, dot, normalize, scale, sub } from '../../curves/vec3';
import type { PressurePreset, ShapeKind } from './drawingState';

export interface ShapeInput {
  kind: ShapeKind;
  /** Press point and current point (surface-local). */
  a: Vec3;
  b: Vec3;
  /** Arc: a point the arc passes through (else a half circle bulging left of a->b). */
  through?: Vec3;
  /** Square / circle (Shift). */
  square?: boolean;
  /** Ellipse / rectangle drawn from the centre (Ctrl). */
  fromCentre?: boolean;
}

export interface ShapePath {
  path: BezierPath;
  pointTypes?: string[];
}

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Straight cubic between two anchors (handles at thirds, so tangents are defined). */
function polyPath(anchors: Vec3[], closed: boolean): ShapePath {
  const n = anchors.length;
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = anchors[(i - 1 + n) % n], next = anchors[(i + 1) % n], p = anchors[i];
    const hin = i === 0 && !closed ? lerp(p, next, -1 / 3) : lerp(p, prev, 1 / 3);
    const hout = i === n - 1 && !closed ? lerp(p, prev, -1 / 3) : lerp(p, next, 1 / 3);
    pts.push(...p, ...hin, ...hout);
  }
  return { path: { closed, points: pts }, pointTypes: anchors.map(() => 'corner') };
}

/** Corners of the box spanned by the input (local x/y axes), honouring square / from-centre. */
function box(inp: ShapeInput): { c: Vec3; rx: number; ry: number } {
  let dx = inp.b[0] - inp.a[0], dy = inp.b[1] - inp.a[1];
  if (inp.square) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * m;
    dy = Math.sign(dy || 1) * m;
  }
  const z = (inp.a[2] + inp.b[2]) / 2;
  if (inp.fromCentre) return { c: [inp.a[0], inp.a[1], z], rx: Math.abs(dx), ry: Math.abs(dy) };
  return { c: [inp.a[0] + dx / 2, inp.a[1] + dy / 2, z], rx: Math.abs(dx) / 2, ry: Math.abs(dy) / 2 };
}

const KAPPA = 0.5522847498;

/** Bezier arc from angle t0 to t1 around centre with orthonormal axes u, v (radius r), segments <= 90 deg. */
function arcPath(c: Vec3, u: Vec3, v: Vec3, r: number, t0: number, t1: number, closed = false): BezierPath {
  const span = t1 - t0;
  const segs = closed ? 4 : Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9));
  const step = span / segs;
  const k = (4 / 3) * Math.tan(step / 4) * r;
  const at = (t: number): Vec3 => add(c, add(scale(u, r * Math.cos(t)), scale(v, r * Math.sin(t))));
  const tan = (t: number): Vec3 => add(scale(u, -Math.sin(t)), scale(v, Math.cos(t)));
  const pts: number[] = [];
  const count = closed ? segs : segs + 1;
  for (let i = 0; i < count; i++) {
    const t = t0 + step * i;
    const p = at(t), d = tan(t);
    pts.push(...p, ...sub(p, scale(d, k)), ...add(p, scale(d, k)));
  }
  return { closed, points: pts };
}

export function shapePath(inp: ShapeInput): ShapePath | null {
  const { a, b } = inp;
  if (inp.kind === 'line') {
    if (distance(a, b) < 1e-6) return null;
    return polyPath([a, b], false);
  }
  if (inp.kind === 'rectangle') {
    const { c, rx, ry } = box(inp);
    if (rx < 1e-6 || ry < 1e-6) return null;
    return polyPath([[c[0] - rx, c[1] - ry, c[2]], [c[0] + rx, c[1] - ry, c[2]], [c[0] + rx, c[1] + ry, c[2]], [c[0] - rx, c[1] + ry, c[2]]], true);
  }
  if (inp.kind === 'ellipse') {
    const { c, rx, ry } = box(inp);
    if (rx < 1e-6 || ry < 1e-6) return null;
    const pts: number[] = [];
    const quads: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    for (const [cx, cy] of quads) {
      const p: Vec3 = [c[0] + cx * rx, c[1] + cy * ry, c[2]];
      // tangent direction for counter-clockwise travel (x, y) -> (-y, x)
      const d: Vec3 = [-cy * rx * KAPPA, cx * ry * KAPPA, 0];
      pts.push(...p, ...sub(p, d), ...add(p, d));
    }
    return { path: { closed: true, points: pts } };
  }
  // arc through a, m, b
  if (distance(a, b) < 1e-6) return null;
  const chord = sub(b, a);
  const mid = lerp(a, b, 0.5);
  const m = inp.through ?? add(mid, scale(normalize([-chord[1], chord[0], 0]), distance(a, b) / 2));
  const n = cross(sub(m, a), sub(b, a));
  const nl = Math.hypot(n[0], n[1], n[2]);
  if (nl < 1e-6 * distance(a, b) ** 2) return polyPath([a, b], false); // collinear: straight line
  // circumcentre
  const ab = sub(b, a), am = sub(m, a);
  const ab2 = dot(ab, ab), am2 = dot(am, am);
  const nn = dot(n, n);
  const centre = add(a, scale(add(scale(cross(ab, n), am2), scale(cross(n, am), ab2)), 1 / (2 * nn)));
  const r = distance(centre, a);
  const u = normalize(sub(a, centre));
  const v = normalize(cross(scale(n, 1 / nl), u));
  const ang = (p: Vec3) => {
    const d = sub(p, centre);
    let t = Math.atan2(dot(d, v), dot(d, u));
    if (t < 0) t += Math.PI * 2;
    return t;
  };
  // from a (angle 0) to b, the way that passes m
  const tb = ang(b), tm = ang(m);
  return { path: arcPath(centre, u, v, r, 0, tm < tb ? tb : tb - Math.PI * 2) };
}

// ---------------------------------------------------------------------------- pressure profiles

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Synthetic pen pressure along the shape (u = normalised arc length). */
export function pressureAt(preset: PressurePreset, u: number): number {
  switch (preset) {
    case 'even': return 0.75;
    case 'taper': return 0.1 + 0.9 * smooth(0, 0.25, u) * smooth(0, 0.25, 1 - u);
    case 'taperEnd': return 0.1 + 0.9 * smooth(0, 0.6, 1 - u);
    case 'swell': return 0.2 + 0.8 * Math.sin(Math.PI * u);
  }
}

/** Pen samples along a path at constant speed, with the preset's pressure. */
export function syntheticSamples(path: BezierPath, preset: PressurePreset, speedUnitsPerSec: number, count = 0): PenSample[] {
  const res = resampleByArcLength(path, count || 64);
  const out: PenSample[] = [];
  const n = res.positions.length / 3;
  const len = res.length || 1;
  for (let i = 0; i < n; i++) {
    const u = n > 1 ? i / (n - 1) : 0;
    out.push({
      x: res.positions[i * 3], y: res.positions[i * 3 + 1], z: res.positions[i * 3 + 2],
      pressure: pressureAt(preset, u), tiltX: 0, tiltY: 0, twist: 0,
      t: ((u * len) / Math.max(1e-6, speedUnitsPerSec)) * 1000,
    });
  }
  return out;
}

export interface ShapeStrokeParams {
  id: Id;
  surface: Id;
  look: Id;
  color: RGBA;
  seed: number;
  /** Brush in surface-local units. */
  brush: Brush;
  preset: PressurePreset;
}

/** The shape as an ordinary stroke: exact curve, channels from the brush dynamics, no raw recording. */
export function shapeStroke(sp: ShapePath, p: ShapeStrokeParams): Stroke {
  const length = resampleByArcLength(sp.path, 64).length;
  const count = Math.max(16, Math.min(512, Math.round(length / Math.max(1, p.brush.width / 2))));
  const samples = syntheticSamples(sp.path, p.preset, p.brush.speedMax * 0.1, count);
  const round = (a: number[]) => a.map((v) => Math.round(v * 1e4) / 1e4);
  const stroke: Stroke = {
    id: p.id,
    kind: 'ink',
    surface: p.surface,
    look: p.look,
    color: [...p.color] as RGBA,
    seed: p.seed,
    curve: { type: 'bezier', closed: sp.path.closed, count: sp.path.points.length / 9, points: round(sp.path.points) },
    channels: buildChannelCurves(samples, p.brush, p.seed),
  };
  if (sp.pointTypes) stroke.curve.pointTypes = [...sp.pointTypes];
  return stroke;
}
