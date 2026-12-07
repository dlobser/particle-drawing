/**
 * Scene hierarchy and constraints (spec "cameras": rigs and hierarchy, constraints).
 *
 * world = parent.world x local, evaluated lazily with memoisation so any depth and any order of
 * nodes in the file works. Constraints are solved after the hierarchy, per node, in this order:
 * parent (weighted, full/position/rotation), follow path, look at, noise (handheld). A constrained
 * node's children inherit the constrained world, so a camera can ride a spinning group and stay
 * aimed. Cycles (a node constrained to its own descendant) are broken by ignoring the constraint
 * that would close the loop.
 *
 * Constraint data lives on the node: `node.constraints = { parent?, path?, lookAt?, noise? }`.
 * Every numeric field is a plain property, so it is keyable through the property registry
 * (paths like "constraints.lookAt.weight").
 */
import { buildArcLengthTable, paramAtLength, type ArcLengthTable } from '../../curves/arcLength';
import { cubicDerivative, cubicPoint, segmentControls, segmentCount } from '../../curves/bezier';
import { completeTransform, type Id, type SceneNode, type Stroke, type Vec3 } from '../../core/types';
import { eulerToMat3, mul3, type Mat3 } from './euler';
import {
  add, blendMatrices, composeTransform, cross, decomposeTRS, dot, fromTRS, getTranslation, lookRotation, m4, m4inv, m4mul, normalize, scale, sub,
  transformDir, transformPoint, type M4,
} from './xform';

export interface ParentConstraint {
  enabled?: boolean;
  target: Id;
  weight?: number;
  /** full | position | rotation */
  mode?: 'full' | 'position' | 'rotation';
  /** Local offset matrix relative to the target (captured when the constraint is made). */
  offset?: number[];
}

export interface PathConstraint {
  enabled?: boolean;
  /** Stroke id (any drawn line can be a track). */
  target: Id;
  /** 0..1 along the stroke by arc length. */
  u?: number;
  /** Face along the path (local -Z forward). */
  face?: boolean;
  /** Bank amount (degrees of roll per radian of turn); 0 = no bank. */
  bank?: number;
  weight?: number;
}

export interface LookAtConstraint {
  enabled?: boolean;
  /** Node or stroke id. */
  target: Id;
  up?: Vec3;
  /** Node whose position gives the up direction (overrides `up`). */
  upObject?: Id;
  /** World offset added to the target position. */
  offset?: Vec3;
  weight?: number;
}

export interface NoiseConstraint {
  enabled?: boolean;
  /** Rotation amplitude per axis, degrees. */
  amplitude?: Vec3;
  /** Cycles per second. */
  frequency?: number;
  seed?: number;
  weight?: number;
}

export interface ConstraintSet {
  parent?: ParentConstraint;
  path?: PathConstraint;
  lookAt?: LookAtConstraint;
  noise?: NoiseConstraint;
}

export function constraintsOf(n: SceneNode): ConstraintSet {
  const c = n.constraints;
  return c && typeof c === 'object' && !Array.isArray(c) ? (c as ConstraintSet) : {};
}

const on = (c: { enabled?: boolean } | undefined): boolean => !!c && c.enabled !== false;
const w01 = (w: number | undefined) => Math.min(1, Math.max(0, w ?? 1));

export interface HierarchyInput {
  nodes: Map<Id, SceneNode>;
  strokes: Map<Id, Stroke>;
  /** Time in frames. */
  time: number;
  fps: number;
}

export interface Hierarchy {
  /** World matrix of a node (identity for unknown ids). */
  worldOf(id: Id): M4;
  /** Model matrix of a stroke: strokeParentWorld x stroke.transform. */
  strokeModel(stroke: Stroke): M4;
  /**
   * The world a stroke's (surface-local) points live in: its surface's world, carried by its group
   * (`stroke.group`) when it has one. See `strokeParentMatrix`.
   */
  strokeParentWorld(stroke: Stroke): M4;
  /** World point and tangent on a stroke at arc fraction u. */
  strokePoint(id: Id, u: number): { p: Vec3; tangent: Vec3 } | null;
  worlds: Map<Id, M4>;
}

export function evaluateHierarchy(input: HierarchyInput): Hierarchy {
  const { nodes, strokes } = input;
  const worlds = new Map<Id, M4>();
  const visiting = new Set<Id>();
  const tables = new Map<Id, ArcLengthTable>();

  const strokeParentWorld = (s: Stroke): M4 => strokeParentMatrix(nodes, s, worldOf);

  const strokeModel = (s: Stroke): M4 => {
    const parent = strokeParentWorld(s);
    const own = s.transform as SceneNode['transform'] | undefined;
    // a stroke's transform may be partial (written part by part): the rest is identity
    return own ? m4mul(parent, composeTransform(completeTransform(own))) : parent;
  };

  const strokePoint = (id: Id, u: number) => {
    const s = strokes.get(id);
    if (!s || !s.curve || s.curve.count < 1) return null;
    const path = { closed: s.curve.closed, points: s.curve.points };
    let table = tables.get(id);
    if (!table) tables.set(id, (table = buildArcLengthTable(path)));
    const param = paramAtLength(table, Math.min(1, Math.max(0, u)) * table.total);
    const segs = segmentCount(path);
    let p: Vec3, d: Vec3;
    if (segs === 0) {
      p = [s.curve.points[0], s.curve.points[1], s.curve.points[2]];
      d = [1, 0, 0];
    } else {
      const f = param * segs;
      const si = Math.min(segs - 1, Math.floor(f));
      const c = segmentControls(path, si);
      p = cubicPoint(c, f - si) as Vec3;
      d = cubicDerivative(c, f - si) as Vec3;
    }
    const m = strokeModel(s);
    return { p: transformPoint(m, p), tangent: normalize(transformDir(m, d)) };
  };

  /** World position of a node or stroke target (strokes: their middle). */
  const targetPos = (id: Id): Vec3 | null => {
    if (nodes.has(id)) return visiting.has(id) ? null : getTranslation(worldOf(id));
    if (strokes.has(id)) return strokePoint(id, 0.5)?.p ?? null;
    return null;
  };

  function worldOf(id: Id): M4 {
    const cached = worlds.get(id);
    if (cached) return cached;
    const n = nodes.get(id);
    if (!n || visiting.has(id)) return m4();
    visiting.add(id);
    const local = composeTransform(n.transform);
    let world = n.parent && nodes.has(n.parent) ? m4mul(worldOf(n.parent), local) : local;
    world = applyConstraints(n, world);
    visiting.delete(id);
    worlds.set(id, world);
    return world;
  }

  function applyConstraints(n: SceneNode, base: M4): M4 {
    const c = constraintsOf(n);
    let world = base;

    if (on(c.parent) && c.parent!.target && nodes.has(c.parent!.target) && !visiting.has(c.parent!.target)) {
      const pc = c.parent!;
      const tw = m4mul(worldOf(pc.target), (pc.offset as unknown as M4) ?? m4());
      const w = w01(pc.weight);
      const mode = pc.mode ?? 'full';
      if (mode === 'full') world = blendMatrices(world, tw, w);
      else {
        const a = decomposeTRS(world), b = decomposeTRS(tw);
        if (mode === 'position') world = fromTRS(lerp3(a.t, b.t, w), a.r, a.s);
        else world = fromTRS(a.t, decomposeTRS(blendMatrices(fromTRS([0, 0, 0], a.r, [1, 1, 1]), fromTRS([0, 0, 0], b.r, [1, 1, 1]), w)).r, a.s);
      }
    }

    if (on(c.path) && c.path!.target) {
      const pc = c.path!;
      const hit = strokePoint(pc.target, pc.u ?? 0);
      if (hit) {
        const d = decomposeTRS(world);
        const w = w01(pc.weight);
        let r = d.r;
        if (pc.face) {
          let face = lookRotation(hit.tangent, [0, 1, 0]);
          const bank = pc.bank ?? 0;
          if (bank) {
            const ahead = strokePoint(pc.target, Math.min(1, (pc.u ?? 0) + 0.01));
            if (ahead) {
              // signed turn about world up, in radians per 1% of the path
              const turn = Math.atan2(dot(cross(hit.tangent, ahead.tangent), [0, 1, 0]), dot(hit.tangent, ahead.tangent));
              face = mul3(face, eulerToMat3([0, 0, -bank * turn * 10], 'XYZ'));
            }
          }
          r = w >= 1 ? face : decomposeTRS(blendMatrices(fromTRS([0, 0, 0], d.r, [1, 1, 1]), fromTRS([0, 0, 0], face, [1, 1, 1]), w)).r;
        }
        world = fromTRS(lerp3(d.t, hit.p, w), r, d.s);
      }
    }

    if (on(c.lookAt) && c.lookAt!.target) {
      const lc = c.lookAt!;
      const tp = targetPos(lc.target);
      if (tp) {
        const d = decomposeTRS(world);
        const aim = add(tp, lc.offset ?? [0, 0, 0]);
        let up: Vec3 = lc.up ?? [0, 1, 0];
        if (lc.upObject) {
          const uo = targetPos(lc.upObject);
          if (uo) up = sub(uo, d.t);
        }
        const dir = sub(aim, d.t);
        if (Math.hypot(...dir) > 1e-9) {
          const R = lookRotation(dir, up);
          const w = w01(lc.weight);
          const r = w >= 1 ? R : decomposeTRS(blendMatrices(fromTRS([0, 0, 0], d.r, [1, 1, 1]), fromTRS([0, 0, 0], R, [1, 1, 1]), w)).r;
          world = fromTRS(d.t, r, d.s);
        }
      }
    }

    if (on(c.noise)) {
      const nc = c.noise!;
      const amp = nc.amplitude ?? [1, 1, 0.5];
      const f = nc.frequency ?? 0.5;
      const secs = input.time / Math.max(1, input.fps);
      const seed = nc.seed ?? 1;
      const w = w01(nc.weight);
      const r: Vec3 = [0, 1, 2].map((k) => amp[k] * w * smoothNoise(secs * f, seed * 7.31 + k * 101.7)) as Vec3;
      world = m4mul(world, fromTRS([0, 0, 0], eulerToMat3(r, 'XYZ'), [1, 1, 1]));
    }
    return world;
  }

  for (const id of nodes.keys()) worldOf(id);
  return { worldOf, strokeModel, strokeParentWorld, strokePoint, worlds };
}

/**
 * One parent concept for strokes. A stroke's points are stored in its surface's local space
 * (`stroke.surface`) and it may also belong to a group (`stroke.group`). Both are scene nodes; the
 * group carries the stroke like a parent:
 *
 *   parent = W(group) x inverse(W(A)) x W(surface)      A = lowest common ancestor of group and surface
 *
 * so a surface inside the group is moved once (A = group -> W(surface)), a group inside the surface
 * adds its relative transform (A = surface -> W(group)), and unrelated nodes compose
 * (A = world -> W(group) x W(surface)). Groups at rest (identity) change nothing.
 */
export function strokeParentMatrix(nodes: Map<Id, SceneNode>, s: Stroke, worldOf: (id: Id) => M4): M4 {
  const surf = s.surface && nodes.has(s.surface) ? s.surface : null;
  const g = typeof s.group === 'string' && nodes.has(s.group) ? (s.group as Id) : null;
  const Ws = surf ? worldOf(surf) : m4();
  if (!g || g === surf) return Ws;
  const sChain = new Set<Id>(surf ? [surf, ...ancestors(nodes, surf)] : []);
  const A = [g, ...ancestors(nodes, g)].find((id) => sChain.has(id)) ?? null;
  if (A === g) return Ws;
  const Wg = worldOf(g);
  if (!A) return m4mul(Wg, Ws);
  return m4mul(Wg, m4mul(m4inv(worldOf(A)), Ws));
}

const lerp3 = (a: Vec3, b: Vec3, w: number): Vec3 => add(a, scale(sub(b, a), w));

/** Deterministic 1D value noise in -1..1 (smoothstep between hashed lattice values). */
export function smoothNoise(x: number, seed: number): number {
  const i = Math.floor(x), f = x - i;
  const s = f * f * (3 - 2 * f);
  const h = (k: number) => {
    const v = Math.sin((k + seed) * 127.1 + seed * 311.7) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  };
  return h(i) * (1 - s) + h(i + 1) * s;
}

/** Ancestors of a node, nearest first (cycle safe). */
export function ancestors(nodes: Map<Id, SceneNode>, id: Id): Id[] {
  const out: Id[] = [];
  const seen = new Set<Id>([id]);
  let cur = nodes.get(id)?.parent ?? null;
  while (cur && !seen.has(cur)) {
    out.push(cur);
    seen.add(cur);
    cur = nodes.get(cur)?.parent ?? null;
  }
  return out;
}

/** Would making `parent` the parent of `child` create a cycle? */
export function wouldCycle(nodes: Map<Id, SceneNode>, child: Id, parent: Id | null): boolean {
  if (!parent) return false;
  if (parent === child) return true;
  return ancestors(nodes, parent).includes(child);
}

export type { Mat3 };
