/**
 * Per-frame force preparation: force nodes of an evaluated scene -> packed records (record.ts) +
 * CPU extras, and the rule for which forces reach a stroke at which stage.
 *
 * Reach (spec "forces" > Global or local), applied in this order:
 *  1. Scope by attachment: a force at the scene root is global. Parented (directly or through other
 *     nodes) under a group -> strokes in that group and its sub-groups; under a surface -> strokes on
 *     that surface; `attach: { layer }` -> strokes on that layer; `attach: { stroke }` -> that stroke
 *     only (its transform is then in the stroke's space). The first group/surface ancestor decides.
 *  2. Include / exclude lists (`affects: { mode, ids }`; ids may be strokes, groups, layers, Looks).
 *  3. Inner levels can switch an inherited effect off: `effectsOff: [forceId]` on the stroke, any of its
 *     groups, its surface, or its layer.
 *  4. A carrier stroke is not affected by its own following force unless includeCarrier.
 *  5. Target: force.target, overridden by the innermost `forceTarget` (stroke, groups, surface, layer).
 *  6. Culled per stroke by world bounding box.
 * At most MAX_FORCES enabled forces per frame (document order); extra ones are ignored with a warning.
 */
import { mat4 } from 'gl-matrix';
import { evaluateCurve1D, resolveSlopes, type Curve1D } from '../../curves/curve1d';
import { readParam } from '../../core/properties/resolve';
import { activityAt, readActivity } from '../../core/effects/activity';
import type { Id, Layer, PDDocument, SceneNode, Stroke } from '../../core/types';
import { composeTransform } from '../scene/xform';
import type { EvaluatedScene } from '../evaluate';
import { SAMPLE_FLOATS, S_POS } from '../bake/layout';
import { carrierBaked, followPlacement } from './follow';
import { isVectorField, listFields, makeFieldSampler } from './field';
import type { ForceExtra, ForceSlot, PointInfo } from './math';
import {
  CPU_ONLY_KINDS, ENUM_PARAMS, FALLOFFS, FORCE_FLOATS, KIND_ID, KIND_PARAMS, MAX_FORCES, R_AX, R_AY, R_AZ, R_C, R_CORE, R_DELAY,
  R_ENABLED, R_FALLOFF, R_INV, R_KIND, R_MAXOFF, R_P, R_PMUL, R_RADIUS, R_RISE, R_SHAPE, R_SMUL, R_SPACE, R_STRENGTH, R_TABLE,
  R_TIMING, SHAPES, TIMINGS, type ForceKind,
} from './record';

export type ForceTarget = 'strokes' | 'particles' | 'both';
export type Scope = { kind: 'global' } | { kind: 'group' | 'surface' | 'layer' | 'stroke'; id: Id };

export interface PreparedForce {
  id: Id;
  node: SceneNode;
  kind: ForceKind;
  /** Index in this frame's force table (particle mask bit). */
  index: number;
  rec: Float32Array;
  extra: ForceExtra;
  target: ForceTarget;
  scope: Scope;
  affects: { mode: 'all' | 'include' | 'exclude'; ids: Set<Id> };
  carrier: Id | null;
  includeCarrier: boolean;
  /** World AABB of the falloff region; null = unbounded. */
  bounds: [number[], number[]] | null;
  world: mat4;
  /** Record scaled by the stroke / particle amount (what each stage evaluates). */
  strokeSlot: ForceSlot;
  particleSlot: ForceSlot;
}

export interface PreparedFrame {
  time: number;
  fps: number;
  forces: PreparedForce[];
  /** MAX_FORCES records, packed (GPU table). */
  table: Float32Array;
}

const r = <T>(n: SceneNode, path: string) => readParam<T>(n as Record<string, unknown>, 'node:force', path);
const BIG = 1e7;
let warned = false;

/** Scope of a force from its attachment (see header). */
export function forceScope(node: SceneNode, nodes: (id: Id) => SceneNode | undefined): Scope {
  const at = node.attach as { layer?: Id; stroke?: Id } | undefined;
  if (at?.stroke) return { kind: 'stroke', id: at.stroke };
  if (at?.layer) return { kind: 'layer', id: at.layer };
  let pid = node.parent;
  const seen = new Set<Id>();
  while (pid && !seen.has(pid)) {
    seen.add(pid);
    const p = nodes(pid);
    if (!p) break;
    if (p.type === 'group') return { kind: 'group', id: p.id };
    if (p.type === 'surface') return { kind: 'surface', id: p.id };
    pid = p.parent;
  }
  return { kind: 'global' };
}

/** Group chain of a stroke (inner to outer). */
export function groupChain(stroke: Stroke, nodes: (id: Id) => SceneNode | undefined): Id[] {
  const out: Id[] = [];
  let gid = stroke.group as Id | undefined;
  while (gid && !out.includes(gid)) {
    const g = nodes(gid);
    if (!g) break;
    if (g.type === 'group') out.push(gid);
    gid = g.parent ?? undefined;
  }
  return out;
}

/** Surface and its ancestors. */
function surfaceChain(stroke: Stroke, nodes: (id: Id) => SceneNode | undefined): Id[] {
  const out: Id[] = [];
  let id: Id | null | undefined = stroke.surface;
  while (id && !out.includes(id)) {
    out.push(id);
    id = nodes(id)?.parent;
  }
  return out;
}

export function packRecord(n: SceneNode, world: mat4, strengthMul: number, radiusMul: number): Float32Array {
  const rec = new Float32Array(FORCE_FLOATS);
  const kind = String(r(n, 'kind') ?? 'wave') as ForceKind;
  const inv = mat4.invert(mat4.create(), world) ?? mat4.create();
  rec.set(inv, R_INV);
  const col = (c: number) => {
    const v = [world[c * 4], world[c * 4 + 1], world[c * 4 + 2]];
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  rec.set(col(0), R_AX);
  rec.set(col(1), R_AY);
  rec.set(col(2), R_AZ);
  rec.set([world[12], world[13], world[14]], R_C);
  rec[R_KIND] = KIND_ID[kind] ?? KIND_ID.wave;
  rec[R_STRENGTH] = Number(r(n, 'strength')) * strengthMul;
  rec[R_RADIUS] = Math.max(1e-3, Number(r(n, 'radius')) * radiusMul);
  rec[R_CORE] = Number(r(n, 'core'));
  rec[R_FALLOFF] = Math.max(0, FALLOFFS.indexOf(String(r(n, 'falloff')) as never));
  rec[R_SHAPE] = Math.max(0, SHAPES.indexOf(String(r(n, 'shape')) as never));
  rec[R_MAXOFF] = Number(r(n, 'maxOffset')) || 0;
  rec[R_PMUL] = Number(r(n, 'particleMul'));
  rec[R_SMUL] = Number(r(n, 'strokeMul'));
  rec[R_TIMING] = Math.max(0, TIMINGS.indexOf(String(r(n, 'timing')) as never));
  rec[R_DELAY] = Number(r(n, 'delay')) || 0;
  rec[R_RISE] = Number(r(n, 'rise'));
  rec[R_SPACE] = r(n, 'space') === 'surface' ? 1 : 0;
  rec[R_ENABLED] = r(n, 'enabled') === false ? 0 : 1;
  (KIND_PARAMS[kind] ?? []).forEach((name, i) => {
    const v = r<unknown>(n, name);
    rec[R_P + i] = ENUM_PARAMS[name] ? Math.max(0, ENUM_PARAMS[name].indexOf(String(v))) : typeof v === 'boolean' ? (v ? 1 : 0) : Number(v) || 0;
  });
  const curve = r<Curve1D>(n, 'falloffCurve');
  if (curve?.keys?.length) {
    const sl = resolveSlopes(curve.keys);
    for (let i = 0; i < 16; i++) rec[R_TABLE + i] = evaluateCurve1D(curve, i / 15, sl);
  } else for (let i = 0; i < 16; i++) rec[R_TABLE + i] = 1 - i / 15;
  return rec;
}

function regionBounds(rec: Float32Array, world: mat4): [number[], number[]] | null {
  const shape = SHAPES[Math.round(rec[R_SHAPE])];
  if (shape === 'infinite') return null;
  const rad = rec[R_RADIUS];
  const ext = shape === 'slab' ? [BIG, BIG, rad] : shape === 'cylinder' ? [rad, rad, BIG] : [rad, rad, rad];
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 8; k++) {
    const p = [(k & 1 ? 1 : -1) * ext[0], (k & 2 ? 1 : -1) * ext[1], (k & 4 ? 1 : -1) * ext[2]];
    for (let c = 0; c < 3; c++) {
      const v = world[c] * p[0] + world[4 + c] * p[1] + world[8 + c] * p[2] + world[12 + c];
      mn[c] = Math.min(mn[c], v);
      mx[c] = Math.max(mx[c], v);
    }
  }
  return [mn, mx];
}

/** World polyline of a stroke (for line attract / follow path / attract to shape). */
function strokePath(scene: EvaluatedScene, doc: PDDocument, id: Id): ForceExtra['path'] | undefined {
  const es = scene.strokes.find((s) => s.stroke.id === id);
  const s = es?.stroke ?? doc.strokes.find((x) => x.id === id);
  if (!s) return undefined;
  const model = (es?.model ?? scene.worldMatrices.get(s.surface) ?? mat4.create()) as mat4;
  const b = carrierBaked(s);
  const pts = new Float64Array(b.count * 3), cum = new Float64Array(b.count);
  for (let i = 0; i < b.count; i++) {
    const o = i * SAMPLE_FLOATS + S_POS;
    const x = b.data[o], y = b.data[o + 1], z = b.data[o + 2];
    pts[i * 3] = model[0] * x + model[4] * y + model[8] * z + model[12];
    pts[i * 3 + 1] = model[1] * x + model[5] * y + model[9] * z + model[13];
    pts[i * 3 + 2] = model[2] * x + model[6] * y + model[10] * z + model[14];
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 1] - pts[i * 3 - 2], pts[i * 3 + 2] - pts[i * 3 - 1]);
  }
  return { pts, cum, total: cum[b.count - 1] || 0 };
}

function channelLink(name: string): ForceExtra['channel'] | undefined {
  if (!name || name === 'none') return undefined;
  // resolved per stroke at bake time via the sample values (force.mod.ts sets PointInfo.channels)
  return (info: PointInfo) => ((info as PointInfo & { channels?: (n: string) => number }).channels?.(name) ?? 1);
}

const memo = new WeakMap<EvaluatedScene, PreparedFrame>();

export function prepareForces(doc: PDDocument, scene: EvaluatedScene): PreparedFrame {
  const hit = memo.get(scene);
  if (hit) return hit;
  const fps = scene.settings.fps || 24;
  const t = scene.time;
  const nodeOf = (id: Id) => scene.nodes.get(id);
  const forces: PreparedForce[] = [];
  for (const docNode of doc.nodes) {
    if (docNode.type !== 'force') continue;
    const n = scene.nodes.get(docNode.id) ?? docNode;
    if (r(n, 'enabled') === false) continue;
    // active range / fades (core/effects/activity.ts): outside = not prepared at all, fading = scaled strength
    const act = activityAt(readActivity(n as Record<string, unknown>, 'node:force'), t, scene.settings.frames);
    if (act.factor <= 0) continue;
    if (forces.length >= MAX_FORCES) {
      if (!warned) console.warn(`[forces] more than ${MAX_FORCES} enabled forces: extra ones are ignored`);
      warned = true;
      break;
    }
    const scope = forceScope(n, nodeOf);
    let world = mat4.clone((scene.worldMatrices.get(n.id) ?? composeTransform(n.transform)) as mat4);
    if (scope.kind === 'stroke') {
      // attached to a stroke: the force's transform is in the stroke's space
      const es = scene.strokes.find((s) => s.stroke.id === scope.id);
      if (es) world = mat4.multiply(mat4.create(), es.model as mat4, composeTransform(n.transform) as mat4);
    }
    let strengthMul = 1, radiusMul = 1, carrier: Id | null = null;
    const fol = followPlacement(doc, scene, n, world, t, fps);
    if (fol) {
      world = fol.world;
      strengthMul = fol.strength;
      radiusMul = fol.radius;
      carrier = fol.carrier;
    }
    strengthMul *= act.factor;
    const kind = String(r(n, 'kind')) as ForceKind;
    const rec = packRecord(n, world, strengthMul, radiusMul);
    const extra: ForceExtra = { channel: channelLink(String(r(n, 'channel') ?? 'none')) };
    if (kind === 'field') {
      const fa = listFields(doc).find((f) => f.id === r(n, 'field'));
      const fb = listFields(doc).find((f) => f.id === r(n, 'fieldB'));
      if (fa && isVectorField(fa)) {
        const sw = (scene.worldMatrices.get(fa.surface) ?? mat4.create()) as mat4;
        extra.field = makeFieldSampler(doc, fa, fb, sw, {
          blend: Number(r(n, 'fieldBlend')) || 0,
          scroll: [Number(r(n, 'scrollX')) || 0, Number(r(n, 'scrollY')) || 0],
          rotate: Number(r(n, 'fieldRotate')) || 0,
        }, fps);
        extra.fieldSrc = { a: fa, b: fb && isVectorField(fb) ? fb : undefined, surfaceWorld: sw };
      }
    }
    const pathId = String(r(n, 'pathStroke') ?? '');
    if (pathId && (kind === 'lineAttract' || kind === 'followPath' || kind === 'attractShape')) extra.path = strokePath(scene, doc, pathId);
    const aff = (n.affects ?? {}) as { mode?: string; ids?: Id[] };
    const scaled = (k: number): ForceSlot => {
      const c = rec.slice();
      c[R_STRENGTH] *= k;
      return { rec: c, o: 0, extra };
    };
    forces.push({
      id: n.id, node: n, kind, index: forces.length, rec, extra,
      target: (String(r(n, 'target') ?? 'both') as ForceTarget),
      scope,
      affects: { mode: (aff.mode as 'include' | 'exclude') ?? 'all', ids: new Set(aff.ids ?? []) },
      carrier,
      includeCarrier: r(n, 'follow.includeCarrier') === true,
      bounds: regionBounds(rec, world),
      world,
      strokeSlot: scaled(rec[R_SMUL]),
      particleSlot: scaled(rec[R_PMUL]),
    });
  }
  const table = new Float32Array(MAX_FORCES * FORCE_FLOATS);
  for (const f of forces) table.set(f.particleSlot.rec, f.index * FORCE_FLOATS);
  const frame = { time: t, fps, forces, table };
  memo.set(scene, frame);
  return frame;
}

export interface StrokeLike {
  stroke: Stroke;
  layer: Layer;
  model: ArrayLike<number>;
}

export interface StrokeForces {
  strokes: PreparedForce[];
  particles: PreparedForce[];
  /** Some strokes-stage force reaches the stroke (before bounds culling): re-bake every frame. */
  reachable: boolean;
}

/** Effective target override for a stroke (innermost non-inherit wins). */
export function targetOverride(es: StrokeLike, nodes: (id: Id) => SceneNode | undefined): string {
  const chain: (Record<string, unknown> | undefined)[] = [
    es.stroke as Record<string, unknown>,
    ...groupChain(es.stroke, nodes).map(nodes),
    ...surfaceChain(es.stroke, nodes).map(nodes),
    es.layer as Record<string, unknown>,
  ];
  for (const o of chain) {
    const v = o?.forceTarget as string | undefined;
    if (v && v !== 'inherit') return v;
  }
  return 'inherit';
}

function strokeBounds(s: Stroke, model: ArrayLike<number>): [number[], number[]] {
  const p = s.curve.points;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < p.length; i += 3) {
    for (let c = 0; c < 3; c++) {
      const v = model[c] * p[i] + model[4 + c] * p[i + 1] + model[8 + c] * p[i + 2] + model[12 + c];
      if (v < mn[c]) mn[c] = v;
      if (v > mx[c]) mx[c] = v;
    }
  }
  return [mn, mx];
}

/** Why a force does / does not reach a stroke (for the Effects list). */
export function reachOf(f: PreparedForce, es: StrokeLike, nodes: (id: Id) => SceneNode | undefined, sourceId = es.stroke.id): boolean {
  const s = es.stroke;
  const groups = groupChain(s, nodes);
  const surfaces = surfaceChain(s, nodes);
  const sc = f.scope;
  if (sc.kind === 'stroke' && sc.id !== sourceId) return false;
  if (sc.kind === 'layer' && sc.id !== es.layer.id) return false;
  if (sc.kind === 'group' && !groups.includes(sc.id)) return false;
  if (sc.kind === 'surface' && !surfaces.includes(sc.id)) return false;
  if (f.affects.mode !== 'all') {
    const ids = f.affects.ids;
    const listed = ids.has(sourceId) || ids.has(s.look) || ids.has(es.layer.id) || groups.some((g) => ids.has(g));
    if (f.affects.mode === 'include' ? !listed : listed) return false;
  }
  const offs = [s as Record<string, unknown>, ...groups.map(nodes), ...surfaces.map(nodes), es.layer as Record<string, unknown>];
  if (offs.some((o) => Array.isArray(o?.effectsOff) && (o!.effectsOff as Id[]).includes(f.id))) return false;
  if (f.carrier && f.carrier === sourceId && !f.includeCarrier) return false;
  return true;
}

/** Forces reaching a stroke, split by stage (see header for the rules). */
export function forcesForStroke(frame: PreparedFrame, es: StrokeLike, nodes: (id: Id) => SceneNode | undefined, sourceId = es.stroke.id): StrokeForces {
  const out: StrokeForces = { strokes: [], particles: [], reachable: false };
  if (!frame.forces.length) return out;
  const override = targetOverride(es, nodes);
  if (override === 'none') return out;
  let sb: [number[], number[]] | null = null;
  for (const f of frame.forces) {
    if (f.rec[R_ENABLED] < 0.5 || !reachOf(f, es, nodes, sourceId)) continue;
    const target = override === 'inherit' ? f.target : (override as ForceTarget);
    if (target !== 'particles') out.reachable = true;
    if (f.bounds) {
      sb ??= strokeBounds(es.stroke, es.model);
      const [a, b] = f.bounds;
      if (sb[1][0] < a[0] || sb[0][0] > b[0] || sb[1][1] < a[1] || sb[0][1] > b[1] || sb[1][2] < a[2] || sb[0][2] > b[2]) continue;
    }
    if (target !== 'particles') out.strokes.push(f);
    if (target !== 'strokes' && !CPU_ONLY_KINDS.has(f.kind)) out.particles.push(f);
  }
  return out;
}

export { r as readForce };
