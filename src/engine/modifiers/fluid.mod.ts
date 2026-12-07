/**
 * Fluid effect (spec "forces" > Fluid) through the modifier hook. Cached sims (engine/fluid) carry ink:
 *  - target "strokes": baked samples displaced in the bake stage (engine/fluid/apply.ts), frames rebuilt;
 *  - target "particles": per dot in the particle vertex stage (WGSL `pdFluid`), from a per-stroke slot
 *    (stroke vec4 31.w) and a per-fluid block of maps in the parameter buffer (see fluid.particle.wgsl.ts).
 * Runs after smear and before forces (order 28): the fluid carries the drawn ink, forces add on top.
 * Particle stage: the first fluid reaching a stroke (one per stroke).
 */
import { drawingAt } from '../../core/defaults';
import type { Id, PDDocument, Stroke } from '../../core/types';
import type { EvaluatedScene, EvaluatedStroke } from '../evaluate';
import { headTimeTable, NEVER } from '../forces/age';
import { backFrames, displaceByFluid, packParticleBlock } from '../fluid/apply';
import { FLUID_PARTICLE_WGSL } from '../fluid/fluid.particle.wgsl';
import '../fluid/provider';
import { fluidsForStroke, type FluidHit, type SceneFluid } from '../fluid/scene';
import { STROKE_PARAM_FLOATS } from '../reveal/params';
import { registerParamExtension, type StrokeParamTable } from '../reveal/table';
import type { EchoForceInfo } from './force.mod';
import { rebuildFrames } from './force.mod';
import { registerModifier } from './registry';

interface Info {
  hits: FluidHit[];
  time: number;
  ages: Float32Array;
  es: EvaluatedStroke;
  scene: EvaluatedScene;
  doc: PDDocument;
}

const infos = new WeakMap<Stroke, Info>();
const displaced = new Set<Id>();
const cleanup = new Set<Id>();
const esIndex = new WeakMap<EvaluatedScene, Map<Stroke, EvaluatedStroke>>();

function esFor(stroke: Stroke, scene: EvaluatedScene): EvaluatedStroke | undefined {
  let m = esIndex.get(scene);
  if (!m || !m.has(stroke)) {
    m = new Map(scene.strokes.map((s) => [s.stroke, s]));
    esIndex.set(scene, m);
  }
  return m.get(stroke);
}

registerModifier({
  id: 'fluid',
  dynamic: 'fluid',
  label: 'Fluid',
  order: 28,
  appliesTo(stroke, ctx) {
    infos.delete(stroke);
    const es = esFor(stroke, ctx.scene);
    let on = false;
    if (es && ctx.doc.nodes.some((n) => n.type === 'fluid')) {
      const echo = stroke.__echo as EchoForceInfo | undefined;
      const scene = echo?.scene ?? ctx.scene;
      const time = echo?.time ?? ctx.time;
      const source = echo?.source ?? stroke.id;
      const hits = fluidsForStroke(ctx.doc, scene, es, source);
      if (hits.length) {
        const docStroke = ctx.doc.strokes.find((s) => s.id === source) ?? stroke;
        const start = drawingAt(es.layer, Math.floor(time + 1e-6))?.start ?? es.layer.drawings.find((d) => d.strokes.includes(source))?.start ?? 0;
        infos.set(stroke, { hits, time, ages: headTimeTable(ctx.doc, docStroke, start), es, scene, doc: ctx.doc });
        on = hits.some((h) => h.strokes);
      }
    }
    if (on) displaced.add(stroke.id);
    else if (displaced.delete(stroke.id)) {
      cleanup.add(stroke.id); // one clean re-bake after the fluid stopped bending this line
      return true;
    }
    return on || (infos.get(stroke)?.hits.length ?? 0) > 0;
  },
  timeDependent: (stroke) => cleanup.delete(stroke.id) || (infos.get(stroke)?.hits.some((h) => h.strokes) ?? false),
  displace(baked, stroke) {
    const info = infos.get(stroke);
    if (!info) return;
    const fluids = info.hits.filter((h) => h.strokes).map((h) => h.fluid);
    if (!fluids.length) return;
    // frames are rebuilt only when ink moved, so an undisturbed frame matches the plain bake exactly
    if (displaceByFluid(baked, info.es.model as ArrayLike<number>, fluids, info.time, info.ages)) rebuildFrames(baked);
  },
  wgsl: { fn: 'pdFluid', code: FLUID_PARTICLE_WGSL },
});

// ---- particle stage
let gen: { table: StrokeParamTable; generation: number; blocks: Map<string, number> } | null = null;

/** Landing range [first, last] of a stroke's places (frames). */
function landingRange(ages: Float32Array): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const a of ages) if (a < NEVER) {
    lo = Math.min(lo, a);
    hi = Math.max(hi, a);
  }
  return lo === Infinity ? [0, -1] : [lo, hi];
}

/**
 * One block per fluid and time per frame, holding the backward maps every particle stroke it reaches in
 * this scene needs (computed from the scene alone, so a frame packs the same whatever came before).
 */
function blockFor(table: StrokeParamTable, f: SceneFluid, info: Info): number {
  if (!gen || gen.table !== table || gen.generation !== table.generation) gen = { table, generation: table.generation, blocks: new Map() };
  const key = `${f.id}|${info.time}`;
  const hit = gen.blocks.get(key);
  if (hit !== undefined) return hit;
  const ranges: [number, number][] = [];
  if (f.settings.timing === 'afterDrawn') {
    for (const es of info.scene.strokes) {
      if (es.stroke.__echo) continue;
      if (!fluidsForStroke(info.doc, info.scene, es).some((h) => h.particles && h.fluid === f)) continue;
      const docStroke = info.doc.strokes.find((s) => s.id === es.stroke.id) ?? es.stroke;
      const start = drawingAt(es.layer, info.scene.frame)?.start ?? 0;
      ranges.push(landingRange(headTimeTable(info.doc, docStroke, start)));
    }
  }
  const frames = backFrames(f.sim!, ranges, info.time);
  const block = packParticleBlock(f, info.time, frames);
  const base = table.reserve(Math.ceil(block.length / STROKE_PARAM_FLOATS));
  table.data.set(block, base * STROKE_PARAM_FLOATS);
  gen.blocks.set(key, base);
  return base;
}

registerParamExtension({
  id: 'fluid',
  dynamic: 'fluid',
  needsSlot: (stroke) => !!infos.get(stroke)?.hits.some((h) => h.particles),
  pack(table, slot, stroke) {
    const info = infos.get(stroke);
    const hit = info?.hits.find((h) => h.particles);
    if (!info || !hit || !hit.fluid.sim) return;
    const f = hit.fluid;
    const base = blockFor(table, f, info);
    const ls = table.reserve(1);
    const o = ls * STROKE_PARAM_FLOATS;
    const d = table.data;
    d[o] = base;
    d[o + 1] = f.settings.timing === 'afterDrawn' ? 1 : 0;
    d[o + 2] = f.settings.strength * f.settings.particleMul;
    d[o + 3] = f.settings.falloff === 'none' ? 0 : f.settings.falloff === 'linear' ? 1 : 2;
    d[o + 4] = f.settings.falloffWidth;
    d[o + 5] = f.domain.size[0];
    d[o + 6] = f.domain.size[1];
    d[o + 7] = info.time;
    d.set(info.ages, o + 8);
    // v[5]: per-dot variation (particles target): spread along the carry, sideways diffusion
    d[o + 20] = f.settings.particleSpread;
    d[o + 21] = f.settings.particleDiffuse;
    d[slot * STROKE_PARAM_FLOATS + 31 * 4 + 3] = ls;
  },
});
