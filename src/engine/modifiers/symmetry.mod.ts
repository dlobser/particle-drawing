/**
 * Symmetry (spec "symmetry"): an ordered effect stack on a stroke and on its groups. Each effect
 * yields matrices in its frame's space (reflections, rotations); the stack multiplies out into one
 * instance list per stroke, drawn as copies of the same baked samples.
 *
 *   stroke.symmetry = [{ type: 'mirror', across: 'x', frame: 'nodeId' }, { type: 'radial', count: 12 }]
 *   stroke.group = 'groupNodeId'   // group (and parent group) stacks apply after the stroke's own
 *
 * The frame is a node (type 'symmetryFrame', or any node); without one the stroke's surface is the
 * frame. Copies are recomputed every frame (cheap) so moving or keying a frame needs no re-bake.
 */
import { mat4, vec3 } from 'gl-matrix';
import { clone, setByPath } from '../../core/path';
import { isSimpleMode } from '../../core/simpleMode';
import type { Id, PDDocument, SceneNode, Stroke } from '../../core/types';
import { evaluateTrackObject, type TrackLike } from '../../curves/keyframes';
import { registerModifier, type ModifierContext } from './registry';

export type MirrorAcross = 'x' | 'y' | 'xy' | 'z' | 'plane';
export type RadialAxis = 'z' | 'x' | 'y' | [number, number, number];

export interface SymmetryVariation {
  /** Give each copy its own grain seed. */
  seed?: boolean;
  /** Hue shift in degrees across all copies (stored; read by styles that support it). */
  hueShift?: number;
  /** Draw-on delay in frames per copy (stored; read by draw-on when it supports copies). */
  delay?: number;
}

export interface SymmetryEffect {
  type: 'mirror' | 'radial';
  enabled?: boolean;
  across?: MirrorAcross;
  plane?: { normal: [number, number, number] };
  count?: number;
  axis?: RadialAxis;
  /** Degrees; below 360 spreads the copies over a fan. */
  arc?: number;
  mirrorEach?: boolean;
  /** Node defining centre and axes. Missing = the stroke's surface. */
  frame?: Id;
  variation?: SymmetryVariation;
  /**
   * Order against forces (spec): 'before' (default) = forces act on the original, the result is
   * instanced and stays perfectly symmetrical; 'after' = each copy responds to forces where it sits.
   * Read it with `forcesAfterSymmetry(stroke, nodes)`.
   */
  forces?: 'before' | 'after';
  [extra: string]: unknown;
}

export const MAX_SYMMETRY_COPIES = 4096;

/** Matrices of one effect in frame space (the identity is always first). */
export function effectMatrices(e: SymmetryEffect): mat4[] {
  if (e.enabled === false) return [mat4.create()];
  if (e.type === 'mirror') {
    const S = (x: number, y: number, z: number) => mat4.fromScaling(mat4.create(), [x, y, z]);
    switch (e.across ?? 'x') {
      case 'x': return [mat4.create(), S(-1, 1, 1)];
      case 'y': return [mat4.create(), S(1, -1, 1)];
      case 'xy': return [mat4.create(), S(-1, 1, 1), S(1, -1, 1), S(-1, -1, 1)];
      case 'z': return [mat4.create(), S(1, 1, -1)];
      case 'plane': {
        const n = vec3.normalize(vec3.create(), (e.plane?.normal ?? [1, 0, 0]) as vec3);
        // Householder reflection I - 2 n n^T
        const m = mat4.create();
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[c * 4 + r] = (r === c ? 1 : 0) - 2 * n[r] * n[c];
        return [mat4.create(), m];
      }
    }
  }
  const { n: count, step } = radialSteps(e);
  const axis = radialAxis(e.axis);
  // reflection across a plane containing the axis (used by mirrorEach)
  const side = Math.abs(axis[2]) < 0.9 ? vec3.normalize(vec3.create(), vec3.cross(vec3.create(), axis, [0, 0, 1])) : vec3.fromValues(0, 1, 0);
  const refl = mat4.create();
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) refl[c * 4 + r] = (r === c ? 1 : 0) - 2 * side[r] * side[c];
  const out: mat4[] = [];
  for (let k = 0; k < count; k++) {
    if (e.mirrorEach && k % 2 === 1) {
      const R = mat4.fromRotation(mat4.create(), (k + 1) * step, axis);
      out.push(mat4.multiply(mat4.create(), R, refl));
    } else out.push(k === 0 ? mat4.create() : mat4.fromRotation(mat4.create(), k * step, axis));
  }
  return out;
}

/**
 * Radial copy count and angle step. A fractional count (keyable) makes ceil(count) copies spaced as
 * if there were `count` of them, so the ring closes continuously as the count grows; the last copy
 * fades in by the fractional part (`effectFades`).
 */
export function radialSteps(e: SymmetryEffect): { n: number; step: number; frac: number } {
  const c = Math.max(1, Math.min(128, Number.isFinite(e.count) ? (e.count as number) : 6));
  const n = Math.max(1, Math.ceil(c - 1e-6));
  const frac = c - Math.floor(c + 1e-6);
  const arc = Math.max(0, Math.min(360, e.arc ?? 360));
  const step = arc >= 360 ? (Math.PI * 2) / c : c > 1 ? ((arc * Math.PI) / 180) / (c - 1) : 0;
  return { n, step, frac: frac > 1e-6 ? frac : 0 };
}

/** Opacity of each matrix of `effectMatrices(e)` (1, except a fading last radial copy). */
export function effectFades(e: SymmetryEffect): number[] {
  const n = effectMatrices(e).length;
  const out = new Array<number>(n).fill(1);
  if (e.enabled !== false && e.type === 'radial') {
    const { frac } = radialSteps(e);
    if (frac > 0 && n > 1) out[n - 1] = frac;
  }
  return out;
}

/** True when any enabled effect of the stroke's stack asks for forces after symmetry. */
export function forcesAfterSymmetry(stroke: Stroke, nodes: (id: Id) => SceneNode | undefined): boolean {
  return symmetryStack(stroke, nodes).some((e) => e.enabled !== false && e.forces === 'after');
}

function radialAxis(a: RadialAxis | undefined): vec3 {
  if (Array.isArray(a)) {
    const v = vec3.normalize(vec3.create(), a as unknown as vec3);
    return vec3.length(v) > 0 ? v : vec3.fromValues(0, 0, 1);
  }
  if (a === 'x') return vec3.fromValues(1, 0, 0);
  if (a === 'y') return vec3.fromValues(0, 1, 0);
  return vec3.fromValues(0, 0, 1);
}

/** Number of instances (original included) the effect list produces, before the limit. */
export function copyCount(effects: readonly SymmetryEffect[]): number {
  let n = 1;
  for (const e of effects) {
    if (e.enabled === false) continue;
    if (e.type === 'mirror') n *= (e.across ?? 'x') === 'xy' ? 4 : 2;
    else n *= radialSteps(e).n;
  }
  return n;
}

/** The full stack for a stroke: its own effects, then its group's, then parent groups'. */
export function symmetryStack(stroke: Stroke, nodes: (id: Id) => SceneNode | undefined): SymmetryEffect[] {
  const out: SymmetryEffect[] = [...((stroke.symmetry as SymmetryEffect[] | undefined) ?? [])];
  let gid = stroke.group as Id | undefined;
  const seen = new Set<Id>();
  while (gid && !seen.has(gid)) {
    seen.add(gid);
    const g = nodes(gid);
    if (!g) break;
    out.push(...((g.symmetry as SymmetryEffect[] | undefined) ?? []));
    gid = g.parent ?? undefined;
  }
  return out.filter((e) => e && (e.type === 'mirror' || e.type === 'radial'));
}

export interface CopyMatrix extends Float32Array {
  /** Per-copy variation for renderers that read it. */
  copyIndex?: number;
  seedOffset?: number;
  hueShift?: number;
  delay?: number;
  /** Opacity multiplier (fractional radial count fades the last copy in). */
  fade?: number;
}

/**
 * Instance matrices (local, applied after the stroke's model matrix), identity excluded.
 * `model` = stroke model (surface world x stroke transform); `frameWorld(id)` = world of a frame
 * node (undefined -> the surface world).
 */
export function symmetryCopies(
  effects: readonly SymmetryEffect[], model: mat4, surfaceWorld: mat4, frameWorld: (id: Id) => mat4 | undefined,
): CopyMatrix[] {
  if (!effects.length) return [];
  let list: mat4[] = [mat4.create()];
  let fades: number[] = [1];
  for (const e of effects) {
    if (e.enabled === false) continue;
    const F = (e.frame && frameWorld(e.frame)) || surfaceWorld;
    const Fi = mat4.invert(mat4.create(), F) ?? mat4.create();
    const mats = effectMatrices(e).map((S) => mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), F, S), Fi));
    const ef = effectFades(e);
    const next: mat4[] = [];
    const nextFades: number[] = [];
    mats.forEach((m, mi) => {
      list.forEach((l, li) => {
        if (next.length >= MAX_SYMMETRY_COPIES) return;
        next.push(mat4.multiply(mat4.create(), m, l));
        nextFades.push(ef[mi] * fades[li]);
      });
    });
    list = next;
    fades = nextFades;
  }
  const Mi = mat4.invert(mat4.create(), model) ?? mat4.create();
  const out: CopyMatrix[] = [];
  const total = list.length;
  const vari = effects.find((e) => e.enabled !== false && e.variation)?.variation;
  for (let k = 1; k < total; k++) {
    const c = mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), Mi, list[k]), model) as CopyMatrix;
    c.copyIndex = k;
    if (vari?.seed) c.seedOffset = k * 7919;
    if (vari?.hueShift) c.hueShift = (vari.hueShift * k) / total;
    if (vari?.delay) c.delay = vari.delay * k;
    if (fades[k] < 1) c.fade = fades[k];
    out.push(c);
  }
  return out;
}

/** Does this copy need its own per-stroke parameter slot (draw-on delay or fade)? */
export function copyNeedsParams(c: CopyMatrix | undefined): boolean {
  return !!c && (!!c.delay || (c.fade !== undefined && c.fade < 1));
}

/**
 * The stroke as one copy should be drawn: draw-on (`reveal.*` tracks) evaluated `delay` frames
 * earlier, and a fading copy's opacity applied through the reveal shape (constant table on the
 * opacity target) so no shader change is needed. A stroke with its own reveal shape keeps it and
 * does not fade (noted in docs/DECISIONS.md).
 */
export function copyParamStroke(stroke: Stroke, c: CopyMatrix, doc: PDDocument, time: number): Stroke {
  const s = clone(stroke) as Stroke;
  if (c.delay && !isSimpleMode(doc.settings)) { // simple mode: no draw-on, so no delayed draw-on per copy
    for (const tr of doc.tracks) {
      if (tr.target !== stroke.id || !tr.path.startsWith('reveal.') || !tr.keys.length || tr.mute === true) continue;
      const v = evaluateTrackObject(tr as TrackLike, time - c.delay);
      if (v !== undefined) setByPath(s, tr.path, v);
    }
  }
  if (c.fade !== undefined && c.fade < 1) {
    const r = (s.reveal ?? {}) as Record<string, unknown>;
    if (!r.shape) {
      s.reveal = {
        ...(stroke.reveal === undefined ? { mode: 'whole', head: 1 } : {}),
        ...r,
        shape: { keys: [[0, c.fade], [1, c.fade]] },
        shapeLength: r.absolute ? 1e9 : 4,
        shapeTargets: ['opacity'],
      };
    }
  }
  return s;
}

function nodeLookup(ctx: ModifierContext) {
  return (id: Id) => ctx.scene.nodes.get(id) ?? (ctx.doc as PDDocument).nodes.find((n) => n.id === id);
}

const modelIndex = new WeakMap<object, Map<Id, mat4>>();

function modelFor(stroke: Stroke, ctx: ModifierContext): { model: mat4; surface: mat4 } {
  let idx = modelIndex.get(ctx.scene);
  if (!idx) {
    idx = new Map(ctx.scene.strokes.map((s) => [s.stroke.id, s.model]));
    modelIndex.set(ctx.scene, idx);
  }
  const es = { model: idx.get(stroke.id) };
  const surface = ctx.scene.strokeParentWorld ? ctx.scene.strokeParentWorld(stroke) : (ctx.scene.worldMatrices.get(stroke.surface) ?? mat4.create());
  return { model: es?.model ?? surface, surface };
}

registerModifier({
  id: 'symmetry',
  label: 'Symmetry',
  order: 50,
  appliesTo: (stroke, ctx) => symmetryStack(stroke, nodeLookup(ctx)).some((e) => e.enabled !== false),
  copies(stroke, ctx) {
    const effects = symmetryStack(stroke, nodeLookup(ctx));
    const { model, surface } = modelFor(stroke, ctx);
    return symmetryCopies(effects, model, surface, (id) => ctx.scene.worldMatrices.get(id));
  },
});
