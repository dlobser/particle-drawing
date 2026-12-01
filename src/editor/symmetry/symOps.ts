/**
 * Symmetry editing (pure): Symmetrize with source-side cut and weld at the axis, Make real.
 * Matrices come from the engine's symmetry modifier so what you edit is what renders.
 */
import { mat4, vec3 } from 'gl-matrix';
import { clone, newId, newSeed, type Id, type Stroke } from '../../core';
import { anchorCount, getAnchor } from '../../curves/bezier';
import type { Vec3 } from '../../curves/vec3';
import { bakeStroke } from '../../engine/bake/bakeStroke';
import { SAMPLE_FLOATS } from '../../engine/bake/layout';
import { radialSteps, symmetryCopies, type SymmetryEffect } from '../../engine/modifiers/symmetry.mod';
import { cutStroke, joinStrokes, reverseStroke, strokePath, transformStroke, withPath } from '../edit/ops';

export type SourceSide = 'all' | 'positive' | 'negative';

export interface SymmetrizeOptions {
  side: SourceSide;
  /** Join strokes that end on the mirror plane with their reflection. */
  weld: boolean;
  /** Distance (units) from the plane that counts as "on the axis". */
  weldTolerance: number;
  /** smooth: end tangent made parallel to the plane before welding; sharp: as drawn. */
  join: 'smooth' | 'sharp';
  /** Radial: keep only the part of each stroke inside one wedge before repeating it. */
  wedge?: boolean;
}

export const defaultSymmetrizeOptions = (): SymmetrizeOptions => ({ side: 'all', weld: true, weldTolerance: 6, join: 'smooth', wedge: false });

/**
 * The two boundary planes (frame space, through the frame origin) of the wedge a radial effect
 * repeats: centred on the frame's +Y (or +X when the axis is Y), one angle step wide.
 * Returns [normal, keepPositive] pairs; the wedge is the intersection of the kept half-spaces.
 */
export function wedgePlanes(e: SymmetryEffect): { n: Vec3; keepPositive: boolean }[] {
  if (e.type !== 'radial') return [];
  const { step } = radialSteps(e);
  if (!(step > 0) || step >= Math.PI * 2 - 1e-9) return [];
  const a = vec3.normalize(vec3.create(), (Array.isArray(e.axis) ? e.axis : e.axis === 'x' ? [1, 0, 0] : e.axis === 'y' ? [0, 1, 0] : [0, 0, 1]) as vec3);
  const ref = Math.abs(a[1]) > 0.9 ? vec3.fromValues(1, 0, 0) : vec3.fromValues(0, 1, 0);
  // centre direction: ref projected perpendicular to the axis
  const u0 = vec3.normalize(vec3.create(), vec3.scaleAndAdd(vec3.create(), ref, a, -vec3.dot(ref, a)));
  const rot = (ang: number) => vec3.transformMat4(vec3.create(), u0, mat4.fromRotation(mat4.create(), ang, a));
  const b1 = rot(-step / 2), b2 = rot(step / 2);
  const n1 = vec3.cross(vec3.create(), a, b1), n2 = vec3.cross(vec3.create(), a, b2);
  return [
    { n: [n1[0], n1[1], n1[2]], keepPositive: true },
    { n: [n2[0], n2[1], n2[2]], keepPositive: false },
  ];
}

/** Mirror planes of an effect in frame space (normal through the frame origin). */
export function mirrorPlanes(e: SymmetryEffect): [number, number, number][] {
  if (e.type !== 'mirror') return [];
  switch (e.across ?? 'x') {
    case 'x': return [[1, 0, 0]];
    case 'y': return [[0, 1, 0]];
    case 'xy': return [[1, 0, 0], [0, 1, 0]];
    case 'z': return [[0, 0, 1]];
    case 'plane': {
      const n = vec3.normalize(vec3.create(), (e.plane?.normal ?? [1, 0, 0]) as vec3);
      return [[n[0], n[1], n[2]]];
    }
  }
}

/** Plane (point + normal) in the stroke's local space. */
export function localPlane(normalFrame: Vec3, model: mat4, frameWorld: mat4): { p: Vec3; n: Vec3 } {
  const toLocal = mat4.multiply(mat4.create(), mat4.invert(mat4.create(), model) ?? mat4.create(), frameWorld);
  const o = vec3.transformMat4(vec3.create(), [0, 0, 0], toLocal);
  const q = vec3.transformMat4(vec3.create(), normalFrame as vec3, toLocal);
  const n = vec3.normalize(vec3.create(), vec3.sub(vec3.create(), q, o));
  // normals transform by the inverse transpose; for rigid/uniform frames the direction is the same
  return { p: [o[0], o[1], o[2]], n: [n[0], n[1], n[2]] };
}

const sd = (q: Vec3, pl: { p: Vec3; n: Vec3 }) => (q[0] - pl.p[0]) * pl.n[0] + (q[1] - pl.p[1]) * pl.n[1] + (q[2] - pl.p[2]) * pl.n[2];

/** Keep the part of a stroke on one side of a plane (strokes are cut where they cross it). */
export function cutToSide(s: Stroke, pl: { p: Vec3; n: Vec3 }, keepPositive: boolean): Stroke[] {
  const b = bakeStroke(s);
  const n = b.count;
  const pos = (i: number): Vec3 => [b.data[i * SAMPLE_FLOATS], b.data[i * SAMPLE_FLOATS + 1], b.data[i * SAMPLE_FLOATS + 2]];
  const sign = keepPositive ? 1 : -1;
  const crossings: number[] = [];
  for (let i = 1; i < n; i++) {
    const a = sd(pos(i - 1), pl) * sign, c = sd(pos(i), pl) * sign;
    if ((a < 0) !== (c < 0)) {
      const f = a / (a - c || 1);
      crossings.push((i - 1 + f) / (n - 1));
    }
  }
  if (!crossings.length) return sd(pos(Math.floor(n / 2)), pl) * sign >= 0 ? [s] : [];
  // cut from the end backwards so earlier u values stay valid on the first piece
  const pieces: { stroke: Stroke; from: number; to: number }[] = [];
  let rest = s, restFrom = 0;
  const bounds = [...crossings];
  let prevU = 0;
  for (const u of bounds) {
    const local = (u - restFrom) / (1 - restFrom);
    const parts = cutStroke(rest, local);
    if (!parts || parts.length < 2) continue;
    pieces.push({ stroke: parts[0], from: prevU, to: u });
    rest = parts[1];
    restFrom = u;
    prevU = u;
  }
  pieces.push({ stroke: rest, from: prevU, to: 1 });
  const out: Stroke[] = [];
  pieces.forEach((pc, k) => {
    const mid = Math.round(((pc.from + pc.to) / 2) * (n - 1));
    if (sd(pos(mid), pl) * sign >= 0) out.push(k === 0 ? { ...pc.stroke, id: s.id } : { ...pc.stroke, id: newId('k') });
  });
  return out;
}

/** Reflect a stroke's points by a local-space matrix (channels kept). */
export function reflectStroke(s: Stroke, m: mat4): Stroke {
  return transformStroke(s, (p) => {
    const v = vec3.transformMat4(vec3.create(), p as vec3, m);
    return [v[0], v[1], v[2]];
  });
}

/** Snap an end anchor onto the plane; with 'smooth', make its handle parallel to the plane. */
function snapEnd(s: Stroke, atStart: boolean, pl: { p: Vec3; n: Vec3 }, smooth: boolean): Stroke {
  const path = strokePath(s);
  const n = anchorCount(path);
  const i = atStart ? 0 : n - 1;
  const pts = [...path.points];
  const a = getAnchor(path, i);
  const d = sd(a, pl);
  const snapped: Vec3 = [a[0] - pl.n[0] * d, a[1] - pl.n[1] * d, a[2] - pl.n[2] * d];
  const delta: Vec3 = [snapped[0] - a[0], snapped[1] - a[1], snapped[2] - a[2]];
  for (const o of [0, 3, 6]) for (let k = 0; k < 3; k++) pts[i * 9 + o + k] += delta[k];
  if (smooth) {
    const ho = atStart ? 6 : 3;
    const h: Vec3 = [pts[i * 9 + ho], pts[i * 9 + ho + 1], pts[i * 9 + ho + 2]];
    const hd = sd(h, pl) - 0;
    for (let k = 0; k < 3; k++) pts[i * 9 + ho + k] = h[k] - pl.n[k] * hd;
  }
  return withPath(s, { closed: path.closed, points: pts });
}

/**
 * Symmetrize one stroke with a mirror effect: cut to the chosen side, and weld pieces that end on
 * the plane with their reflection (those come back with `welded: true` and need no effect).
 */
export function symmetrizeStroke(
  s: Stroke, effect: SymmetryEffect, model: mat4, frameWorld: mat4, o: SymmetrizeOptions,
): { strokes: Stroke[]; welded: Set<Id> } {
  const planes = mirrorPlanes(effect);
  let pieces: Stroke[] = [s];
  const welded = new Set<Id>();
  if (effect.type === 'radial' && o.wedge) {
    for (const w of wedgePlanes(effect)) {
      const pl = localPlane(w.n, model, frameWorld);
      pieces = pieces.flatMap((p) => cutToSide(p, pl, w.keepPositive));
    }
    return { strokes: pieces, welded };
  }
  if (!planes.length) return { strokes: pieces, welded };
  if (o.side !== 'all') {
    for (const nf of planes) {
      const pl = localPlane(nf as Vec3, model, frameWorld);
      pieces = pieces.flatMap((p) => cutToSide(p, pl, o.side === 'positive'));
    }
  }
  if (!o.weld || planes.length !== 1) return { strokes: pieces, welded };
  const pl = localPlane(planes[0] as Vec3, model, frameWorld);
  const mats = symmetryCopies([{ ...effect, enabled: true, frame: '__frame', variation: undefined }], model, frameWorld, () => frameWorld);
  const R = mats[0];
  const out: Stroke[] = [];
  for (let p of pieces) {
    const path = strokePath(p);
    const n = anchorCount(path);
    if (n < 2 || path.closed) {
      out.push(p);
      continue;
    }
    const startOn = Math.abs(sd(getAnchor(path, 0), pl)) <= o.weldTolerance;
    const endOn = Math.abs(sd(getAnchor(path, n - 1), pl)) <= o.weldTolerance;
    if (!startOn && !endOn) {
      out.push(p);
      continue;
    }
    if (endOn) p = snapEnd(p, false, pl, o.join === 'smooth');
    if (startOn) p = snapEnd(p, true, pl, o.join === 'smooth');
    const mirror = reverseStroke(reflectStroke(p, R as mat4));
    // end on plane: p then its mirror (reversed) continues; start on plane: mirror then p
    let joined = endOn ? joinStrokes(p, mirror) : joinStrokes(mirror, p);
    joined = { ...joined, id: p.id };
    if (startOn && endOn) {
      // both ends on the axis: the loop closes on itself
      const pts = strokePath(joined).points;
      const lastIn = pts.slice(pts.length - 6, pts.length - 3);
      const closedPts = pts.slice(0, -9);
      closedPts.splice(3, 3, ...lastIn);
      joined = withPath(joined, { closed: true, points: closedPts });
    }
    welded.add(joined.id);
    out.push(joined);
  }
  return { strokes: out, welded };
}

/** Copies of a stroke as independent strokes (Make real). Local matrices from the modifier. */
export function realCopies(s: Stroke, copies: Float32Array[], newSeeds: boolean): Stroke[] {
  return copies.map((c) => {
    const k = reflectStroke(s, c as mat4);
    k.id = newId('k');
    if (newSeeds) k.seed = newSeed();
    delete k.symmetry;
    if (mat4.determinant(c as mat4) < 0) {
      // reflections flip handedness: keep the side vector consistent by reversing direction
      return { ...reverseStroke(k), id: k.id };
    }
    return k;
  });
}

export { clone };
