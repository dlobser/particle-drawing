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
import type { Id, PDDocument, SceneNode, Stroke } from '../../core/types';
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
  const count = Math.max(1, Math.min(128, Math.floor(e.count ?? 6)));
  const axis = radialAxis(e.axis);
  const arc = Math.max(0, Math.min(360, e.arc ?? 360));
  const step = arc >= 360 ? (Math.PI * 2) / count : count > 1 ? ((arc * Math.PI) / 180) / (count - 1) : 0;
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
    else n *= Math.max(1, Math.min(128, Math.floor(e.count ?? 6)));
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
  for (const e of effects) {
    if (e.enabled === false) continue;
    const F = (e.frame && frameWorld(e.frame)) || surfaceWorld;
    const Fi = mat4.invert(mat4.create(), F) ?? mat4.create();
    const mats = effectMatrices(e).map((S) => mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), F, S), Fi));
    const next: mat4[] = [];
    for (const m of mats) for (const l of list) {
      if (next.length >= MAX_SYMMETRY_COPIES) break;
      next.push(mat4.multiply(mat4.create(), m, l));
    }
    list = next;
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
    out.push(c);
  }
  return out;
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
