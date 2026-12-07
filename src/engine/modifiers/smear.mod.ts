/**
 * Smear (spec "smear") through the modifier hook. Targets keep their stored shape; each evaluation:
 *  - affects "stroke" / "both": bake stage, sample centres displaced (ribbons and dots follow),
 *    frames rebuilt from the displaced positions;
 *  - affects "particles": per dot in the particle vertex stage (WGSL `pdSmear`, smear/smear.wgsl.ts)
 *    from records in the parameter buffer (stroke vec4 23.x); ribbons run the same WGSL per station;
 *  - affects "both": the line bends (bake stage, as "stroke") and the dots are also smudged one by one
 *    (particle stage) at BOTH_DOT_STRENGTH, which feathers the bent line instead of carrying dots twice;
 *  - always: displaced ink tinted toward the carried colour by load x w (per sample, bake stage).
 * Smears apply in draw order, after the target's own shape (surfaceNormal) and before forces.
 * Targets re-bake only when a smear touching them changes (signature, see smear/scene.ts).
 */
import { mat4 } from 'gl-matrix';
import type { Id, Stroke } from '../../core/types';
import { SAMPLE_FLOATS, S_COLOR, S_POS } from '../bake/layout';
import type { EvaluatedScene, EvaluatedStroke } from '../evaluate';
import { STROKE_PARAM_FLOATS } from '../reveal/params';
import { registerParamExtension, type StrokeParamTable } from '../reveal/table';
import { attrAt, isFinite3, smearPoint, type SmearPath, type V3 } from '../smear/math';
import { isSmear, smearsFor, targetSignature, type SceneSmear } from '../smear/scene';
import { MAX_SMEARS_PER_STROKE, SMEAR_GPU_POINTS, SMEAR_RECORD_VEC4S, SMEAR_WGSL } from '../smear/smear.wgsl';
import { rebuildFrames } from './force.mod';
import { registerModifier } from './registry';

/** Signature each target was last baked with. */
const bakedSig = new Map<Id, string>();
/** Particle-stage smears per evaluated stroke object (for the parameter packing). */
const particleSmears = new WeakMap<Stroke, SceneSmear[]>();
const esIndex = new WeakMap<EvaluatedScene, Map<Id, EvaluatedStroke>>();

function esOf(scene: EvaluatedScene, id: Id): EvaluatedStroke | undefined {
  let m = esIndex.get(scene);
  if (!m) esIndex.set(scene, (m = new Map(scene.strokes.map((s) => [s.stroke.id, s]))));
  return m.get(id);
}

/** Displace + tint baked samples of a target (pure on the arrays; exported for tests). */
export function smearBaked(data: Float32Array, count: number, model: ArrayLike<number>, smears: SceneSmear[]): void {
  const M = model;
  const Mi = mat4.invert(mat4.create(), M as mat4) ?? mat4.create();
  const rgb = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    const o = i * SAMPLE_FLOATS;
    const x = data[o + S_POS], y = data[o + S_POS + 1], z = data[o + S_POS + 2];
    let p: V3 = [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
    for (const sm of smears) {
      const res = smearPoint(sm.path, sm.params, p);
      if (res.w <= 0) continue;
      if (sm.affects !== 'particles') p = res.p;
      const k = res.tint * sm.tint;
      if (k > 0) {
        attrAt(sm.path, sm.path.carried, 3, res.s0, rgb);
        for (let c = 0; c < 3; c++) data[o + S_COLOR + c] += (rgb[c] - data[o + S_COLOR + c]) * k;
      }
    }
    // guard: a non-finite displacement (singular model, degenerate smear) keeps the stored sample
    if (!isFinite3(p)) continue;
    data[o + S_POS] = Mi[0] * p[0] + Mi[4] * p[1] + Mi[8] * p[2] + Mi[12];
    data[o + S_POS + 1] = Mi[1] * p[0] + Mi[5] * p[1] + Mi[9] * p[2] + Mi[13];
    data[o + S_POS + 2] = Mi[2] * p[0] + Mi[6] * p[1] + Mi[10] * p[2] + Mi[14];
  }
}

registerModifier({
  id: 'smear',
  dynamic: 'smear',
  label: 'Smear',
  order: 5,
  appliesTo(stroke, ctx) {
    if (isSmear(stroke)) return false;
    const on = smearsFor(ctx.scene, stroke.id).length > 0;
    // one clean re-bake after the last smear stops touching it
    return on || bakedSig.has(stroke.id);
  },
  timeDependent(stroke, ctx) {
    const sig = targetSignature(ctx.scene, esOf(ctx.scene, stroke.id), stroke.id);
    return (bakedSig.get(stroke.id) ?? '') !== sig;
  },
  displace(baked, stroke, ctx) {
    const es = esOf(ctx.scene, stroke.id);
    const smears = smearsFor(ctx.scene, stroke.id).slice(-MAX_SMEARS_PER_STROKE * 4);
    const sig = targetSignature(ctx.scene, es, stroke.id);
    if (sig) bakedSig.set(stroke.id, sig);
    else bakedSig.delete(stroke.id);
    const part = smears.filter((s) => s.affects !== 'stroke');
    if (part.length) particleSmears.set(stroke, part.slice(-MAX_SMEARS_PER_STROKE));
    else particleSmears.delete(stroke);
    if (!es || !smears.length) return;
    smearBaked(baked.data, baked.count, es.model as ArrayLike<number>, smears);
    if (smears.some((s) => s.affects !== 'particles')) rebuildFrames(baked);
  },
  wgsl: { fn: 'pdSmear', code: SMEAR_WGSL },
});

// ---- particle stage records (parameter buffer)
const RECORD_SLOTS = Math.ceil(SMEAR_RECORD_VEC4S / 32);
/** Strength of the per-dot pass of an "affects both" smear, relative to the smear's own. */
export const BOTH_DOT_STRENGTH = 0.5;
let gen: { table: StrokeParamTable; generation: number; bases: Map<SmearPath, number> } | null = null;

function writeRecord(table: StrokeParamTable, sm: SceneSmear): number {
  if (!gen || gen.table !== table || gen.generation !== table.generation) gen = { table, generation: table.generation, bases: new Map() };
  const hit = gen.bases.get(sm.path);
  if (hit !== undefined) return hit;
  // "both": the bake stage already bent the line; the per-dot pass only feathers it
  const k = sm.affects === 'both' ? BOTH_DOT_STRENGTH : 1;
  const base = table.reserve(RECORD_SLOTS);
  const o = base * STROKE_PARAM_FLOATS;
  const d = table.data;
  const P = sm.path;
  const n = Math.min(SMEAR_GPU_POINTS, P.n);
  d[o] = n; d[o + 1] = P.length; d[o + 2] = Math.max(0, sm.params.head) * P.length; d[o + 3] = sm.params.dragLength;
  d[o + 4] = sm.params.pinch; d[o + 5] = sm.params.turbulence; d[o + 6] = sm.params.falloff; d[o + 7] = sm.params.seed;
  const a = [0, 0, 0], one = [0];
  for (let i = 0; i < n; i++) {
    const s = n > 1 ? (P.length * i) / (n - 1) : 0;
    const q = o + (2 + 3 * i) * 4;
    attrAt(P, P.pos, 3, s, a); d[q] = a[0]; d[q + 1] = a[1]; d[q + 2] = a[2]; d[q + 3] = s;
    attrAt(P, P.side, 3, s, a); d[q + 4] = a[0]; d[q + 5] = a[1]; d[q + 6] = a[2]; d[q + 7] = attrAt(P, P.radius, 1, s, one)[0];
    attrAt(P, P.normal, 3, s, a); d[q + 8] = a[0]; d[q + 9] = a[1]; d[q + 10] = a[2]; d[q + 11] = attrAt(P, P.strength, 1, s, one)[0] * k;
  }
  gen.bases.set(sm.path, base);
  return base;
}

registerParamExtension({
  id: 'smear',
  dynamic: 'smear',
  needsSlot: (stroke) => (particleSmears.get(stroke)?.length ?? 0) > 0,
  pack(table, slot, stroke) {
    const list = particleSmears.get(stroke);
    if (!list?.length) return;
    const bases = list.map((sm) => writeRecord(table, sm));
    const ls = table.reserve(1);
    const o = ls * STROKE_PARAM_FLOATS;
    table.data[o] = bases.length;
    bases.forEach((b, i) => (table.data[o + (1 + i) * 4] = b));
    table.data[slot * STROKE_PARAM_FLOATS + 23 * 4] = ls;
  },
});
