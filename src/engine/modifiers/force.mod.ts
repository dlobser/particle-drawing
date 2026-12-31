/**
 * Forces (spec "forces") through the modifier hook:
 *  - target "strokes": displace the baked curve samples in the bake stage (CPU, math.ts), so ribbons
 *    and particles follow. Frames (tangent/normal/side) are re-derived from the displaced positions.
 *  - target "particles": per dot in the particle vertex stage (WGSL `pdForces`, forces.wgsl.ts), fed by
 *    the stroke's parameter block (vec4 24-27: mask, table base, age table) and the force table, which
 *    are written by the "forces" parameter extension below. Vector field forces also get their grids
 *    packed there (forces/fieldGpu.ts), once per frame table.
 * Echo copies (modifiers/echo.mod.ts) carry `__echo` with their own time and extra force iterations:
 * copy k gets D(D(...p)) k x forceSteps times on top of its normal displacement.
 */
import { mat4 } from 'gl-matrix';
import { drawingAt } from '../../core/defaults';
import type { Id, PDDocument, SceneNode, Stroke } from '../../core/types';
import { SAMPLE_FLOATS, S_DENSITY, S_DOTSIZE, S_NORMAL, S_OPACITY, S_POS, S_SCATTER, S_SIDE, S_TAN, S_WIDTH, type BakedStroke } from '../bake/layout';
import type { EvaluatedScene, EvaluatedStroke } from '../evaluate';
import { AGE_TABLE, ageAt, headTimeTable } from '../forces/age';
import { iterateForces, sumForces, type ForceSlot, type PointInfo, type V3 } from '../forces/math';
import { fieldGridAt, type VectorField } from '../forces/field';
import { dotGrid, packFieldBlock, type PackedGrid } from '../forces/fieldGpu';
import { forcesForStroke, prepareForces, type PreparedForce, type PreparedFrame, type StrokeForces } from '../forces/prepare';
import { FORCE_FLOATS, MAX_FORCES, R_FIELD } from '../forces/record';
import { FORCES_WGSL } from '../forces/forces.wgsl';
import { STROKE_PARAM_FLOATS, P_EXT_FORCES } from '../reveal/params';
import { registerParamExtension, type StrokeParamTable } from '../reveal/table';
import { registerModifier, type ModifierContext } from './registry';
import { particleForcesTimeDependent } from '../tilecache/timeDependence';

/** Set on echo copies by echo.mod.ts. */
export interface EchoForceInfo {
  source: Id;
  /** Time (frames) this copy is evaluated at. */
  time: number;
  scene: EvaluatedScene;
  /** Extra iterations: [forces (empty = all reaching the stroke at the strokes stage), steps]. */
  iterations: { forces: Id[]; steps: number }[];
}

interface Info {
  doc: PDDocument;
  frame: PreparedFrame;
  sf: StrokeForces;
  es: EvaluatedStroke;
  source: Id;
  time: number;
  ages: Float32Array;
  echo?: EchoForceInfo;
}

const infos = new WeakMap<Stroke, Info>();
/** Strokes baked with forces last time (re-baked once more when no force reaches them any more). */
const displaced = new Set<Id>();
const esIndex = new WeakMap<EvaluatedScene, Map<Stroke, EvaluatedStroke>>();

function esFor(stroke: Stroke, scene: EvaluatedScene): EvaluatedStroke | undefined {
  let m = esIndex.get(scene);
  if (!m || !m.has(stroke)) {
    m = new Map(scene.strokes.map((s) => [s.stroke, s]));
    esIndex.set(scene, m);
  }
  return m.get(stroke);
}

const nodesOf = (scene: EvaluatedScene, doc: PDDocument) => (id: Id): SceneNode | undefined => scene.nodes.get(id) ?? doc.nodes.find((n) => n.id === id);

/** Compute (and remember for the parameter packing) which forces reach this evaluated stroke. */
export function strokeForceInfo(stroke: Stroke, ctx: ModifierContext): Info | null {
  const es = esFor(stroke, ctx.scene);
  if (!es) return null;
  const echo = stroke.__echo as EchoForceInfo | undefined;
  const scene = echo?.scene ?? ctx.scene;
  const time = echo?.time ?? ctx.time;
  const frame = prepareForces(ctx.doc, scene);
  if (!frame.forces.length) {
    infos.delete(stroke);
    return null;
  }
  const source = echo?.source ?? stroke.id;
  const sf = forcesForStroke(frame, es, nodesOf(scene, ctx.doc), source);
  const docStroke = ctx.doc.strokes.find((s) => s.id === source) ?? stroke;
  const start = drawingAt(es.layer, Math.floor(time + 1e-6))?.start ?? es.layer.drawings.find((d) => d.strokes.includes(source))?.start ?? 0;
  const info: Info = { doc: ctx.doc, frame, sf, es, source, time, ages: headTimeTable(ctx.doc, docStroke, start), echo };
  infos.set(stroke, info);
  return info;
}

const tf = (m: ArrayLike<number>, x: number, y: number, z: number): V3 => [
  m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14],
];
const nrm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

function echoSlots(info: Info): { slots: ForceSlot[]; steps: number }[] {
  return (info.echo?.iterations ?? []).filter((it) => it.steps > 0).map((it) => ({
    steps: it.steps,
    slots: (it.forces.length ? info.sf.strokes.filter((f) => it.forces.includes(f.id)) : info.sf.strokes).map((f) => f.strokeSlot),
  }));
}

/** Displace baked samples (stroke-local) by the strokes-stage forces (+ echo iterations). */
export function displaceBaked(baked: BakedStroke, info: Info): void {
  const slots = info.sf.strokes.map((f) => f.strokeSlot);
  const iters = echoSlots(info);
  if (!slots.length && !iters.some((i) => i.slots.length)) return;
  const M = info.es.model as ArrayLike<number>;
  const Mi = mat4.invert(mat4.create(), M as mat4) ?? mat4.create();
  const d = baked.data;
  const n = baked.count;
  const fps = info.frame.fps;
  const t = info.time;
  for (let i = 0; i < n; i++) {
    const o = i * SAMPLE_FLOATS;
    const u = n > 1 ? i / (n - 1) : 0;
    const p = tf(M, d[o + S_POS], d[o + S_POS + 1], d[o + S_POS + 2]);
    const dir = (k: number) => nrm([M[0] * d[o + k] + M[4] * d[o + k + 1] + M[8] * d[o + k + 2], M[1] * d[o + k] + M[5] * d[o + k + 1] + M[9] * d[o + k + 2], M[2] * d[o + k] + M[6] * d[o + k + 1] + M[10] * d[o + k + 2]]);
    const pi: PointInfo & { channels: (name: string) => number } = {
      u, age: ageAt(info.ages, u, t, fps), tangent: dir(S_TAN), normal: dir(S_NORMAL),
      channels: (name) => {
        const k = ({ width: S_WIDTH, opacity: S_OPACITY, scatter: S_SCATTER, density: S_DENSITY, dotSize: S_DOTSIZE } as Record<string, number>)[name];
        return k === undefined ? 1 : d[o + k] / (name === 'width' ? Math.max(baked.meanWidth, 1e-6) : 1);
      },
    };
    let q: V3 = p;
    if (slots.length) {
      const dp = sumForces(slots, p, t, fps, pi);
      q = [p[0] + dp[0], p[1] + dp[1], p[2] + dp[2]];
    }
    for (const it of iters) if (it.slots.length) q = iterateForces(it.slots, q, t, fps, pi, it.steps);
    const l = tf(Mi, q[0], q[1], q[2]);
    d[o + S_POS] = l[0];
    d[o + S_POS + 1] = l[1];
    d[o + S_POS + 2] = l[2];
  }
  rebuildFrames(baked);
}

/** Tangents from the displaced positions, normal/side re-orthonormalised against them. */
export function rebuildFrames(baked: BakedStroke): void {
  const d = baked.data, n = baked.count;
  if (n < 2) return;
  const P = (i: number): V3 => [d[i * SAMPLE_FLOATS + S_POS], d[i * SAMPLE_FLOATS + S_POS + 1], d[i * SAMPLE_FLOATS + S_POS + 2]];
  for (let i = 0; i < n; i++) {
    const a = P(Math.max(0, i - 1)), b = P(Math.min(n - 1, i + 1));
    const o = i * SAMPLE_FLOATS;
    let t: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    if (Math.hypot(t[0], t[1], t[2]) < 1e-9) t = [d[o + S_TAN], d[o + S_TAN + 1], d[o + S_TAN + 2]];
    t = nrm(t);
    const nv: V3 = [d[o + S_NORMAL], d[o + S_NORMAL + 1], d[o + S_NORMAL + 2]];
    const k = nv[0] * t[0] + nv[1] * t[1] + nv[2] * t[2];
    let nn: V3 = [nv[0] - t[0] * k, nv[1] - t[1] * k, nv[2] - t[2] * k];
    if (Math.hypot(nn[0], nn[1], nn[2]) < 1e-6) continue;
    nn = nrm(nn);
    d[o + S_TAN] = t[0];
    d[o + S_TAN + 1] = t[1];
    d[o + S_TAN + 2] = t[2];
    d[o + S_NORMAL] = nn[0];
    d[o + S_NORMAL + 1] = nn[1];
    d[o + S_NORMAL + 2] = nn[2];
    d[o + S_SIDE] = t[1] * nn[2] - t[2] * nn[1];
    d[o + S_SIDE + 1] = t[2] * nn[0] - t[0] * nn[2];
    d[o + S_SIDE + 2] = t[0] * nn[1] - t[1] * nn[0];
  }
}

registerModifier({
  id: 'forces',
  dynamic: 'forces',
  label: 'Forces',
  order: 30,
  appliesTo(stroke, ctx) {
    const info = strokeForceInfo(stroke, ctx);
    // reachable (not only in bounds): a force moving away must re-bake the stroke back
    const on = !!info && (info.sf.reachable || (info.echo?.iterations.some((i) => i.steps > 0) ?? false));
    if (on) displaced.add(stroke.id);
    else if (displaced.delete(stroke.id)) return true; // one clean re-bake after the last force left
    return on;
  },
  timeDependent: true,
  displace(baked, stroke) {
    const info = infos.get(stroke);
    if (info) displaceBaked(baked, info);
  },
  wgsl: { fn: 'pdForces', code: FORCES_WGSL },
});

// ---- particle stage: stroke block vec4 24-27 + the shared force table
const TABLE_SLOTS = Math.ceil((MAX_FORCES * FORCE_FLOATS) / STROKE_PARAM_FLOATS);
interface Reserved {
  table: StrokeParamTable;
  generation: number;
  base: number;
  frame: PreparedFrame;
  /** Vector fields packed for the dots this generation: force index -> done, field -> its grid block. */
  fields: Set<number>;
  grids: Map<VectorField, PackedGrid>;
}
let reserved: Reserved | null = null;

/** Pack a field force's grids (once per frame table) and point its record at them (fieldGpu.ts). */
function linkField(table: StrokeParamTable, res: Reserved, f: PreparedForce, info: Info): void {
  const src = f.extra.fieldSrc;
  if (!src || res.fields.has(f.index)) return;
  res.fields.add(f.index);
  const grid = (field: VectorField): PackedGrid => {
    let hit = res.grids.get(field);
    if (!hit) {
      const g = dotGrid(fieldGridAt(info.doc, field, info.time));
      const base = table.reserve(Math.ceil(g.data.length / STROKE_PARAM_FLOATS));
      table.data.set(g.data, base * STROKE_PARAM_FLOATS);
      hit = { base, w: g.w, h: g.h, size: field.size };
      res.grids.set(field, hit);
    }
    return hit;
  };
  const a = grid(src.a);
  const b = src.b ? grid(src.b) : null;
  const slot = table.reserve(1);
  const M = src.surfaceWorld;
  packFieldBlock(table.data, slot, a, b, M as ArrayLike<number>, mat4.invert(mat4.create(), M) ?? mat4.create());
  table.data[res.base * STROKE_PARAM_FLOATS + f.index * FORCE_FLOATS + R_FIELD] = slot;
}

registerParamExtension({
  id: 'forces',
  dynamic: 'forces',
  needsSlot: (stroke) => (infos.get(stroke)?.sf.particles.length ?? 0) > 0,
  timeDependent(stroke) {
    const info = infos.get(stroke);
    if (!info) return false;
    return particleForcesTimeDependent(info.sf.particles.map((f) => f.particleSlot), info.ages, info.time, info.frame.fps);
  },
  pack(table, slot, stroke) {
    const info = infos.get(stroke);
    if (!info || !info.sf.particles.length) return;
    if (!reserved || reserved.table !== table || reserved.generation !== table.generation || reserved.frame !== info.frame) {
      const base = table.reserve(TABLE_SLOTS);
      table.data.set(info.frame.table, base * STROKE_PARAM_FLOATS);
      reserved = { table, generation: table.generation, base, frame: info.frame, fields: new Set(), grids: new Map() };
    }
    let mask = 0;
    for (const f of info.sf.particles) {
      mask |= 1 << f.index;
      if (f.kind === 'field') linkField(table, reserved, f, info);
    }
    mask >>>= 0;
    const o = slot * STROKE_PARAM_FLOATS + P_EXT_FORCES;
    table.data[o] = mask & 0xffff;
    table.data[o + 1] = mask >>> 16;
    table.data[o + 2] = reserved.base;
    table.data[o + 3] = 1;
    for (let i = 0; i < AGE_TABLE; i++) table.data[o + 4 + i] = info.ages[i];
  },
});

