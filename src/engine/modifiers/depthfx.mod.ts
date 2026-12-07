/**
 * Depth effects (spec "depth") through the modifier hook.
 *  - Bake stage, per baked sample (world position vs the render camera): depth ramp -> fog, depth
 *    colour, width and density; vignette (spread, fewer dots, dimmer toward the frame edge); focus
 *    sphere looseness (extra jitter + curl drift outside the sphere); depth-of-field conserve ink /
 *    dot size growth, and the ribbon/line approximation (opacity by the same falloff) for Looks
 *    without a particle style. Re-bakes when the camera or the depth settings change.
 *  - Particle vertex stage: the Dark depth-of-field displacement per dot (`pdDof`, depthfx/dof.wgsl.ts).
 * Runs last in the bake stage (after smear and forces). Per-layer `depthFx: false` and per-Look
 * `depth.enabled: false` opt out; `look.depth.focus` scales the focus spread.
 */
import type { Id, Look, Stroke } from '../../core/types';
import { readParam } from '../../core/properties/resolve';
import { SAMPLE_FLOATS, S_COLOR, S_DENSITY, S_DOTSIZE, S_OPACITY, S_POS, S_SCATTER, S_WIDTH } from '../bake/layout';
import type { EvaluatedScene, EvaluatedStroke } from '../evaluate';
import { DOF_WGSL } from '../depthfx/dof.wgsl';
import { curlDrift, depthRamp, dofAmplitude, loosenessAt, shadeSample, vignetteAt } from '../depthfx/math';
import { depthFrame, frameNdc, lookFocus, rampDistance, strokeDepthOn, type DepthFrame } from '../depthfx/scene';
import { STROKE_PARAM_FLOATS } from '../reveal/params';
import { registerParamExtension, type StrokeParamTable } from '../reveal/table';
import { registerModifier, type ModifierContext } from './registry';

const bakedKey = new Map<Id, string>();
const esIndex = new WeakMap<EvaluatedScene, Map<Id, EvaluatedStroke>>();
/** Per evaluated stroke object: data for the particle parameter packing. */
const dotInfo = new WeakMap<Stroke, { frame: DepthFrame; mul: number; grain: number }>();

function esOf(scene: EvaluatedScene, id: Id): EvaluatedStroke | undefined {
  let m = esIndex.get(scene);
  if (!m) esIndex.set(scene, (m = new Map(scene.strokes.map((s) => [s.stroke.id, s]))));
  return m.get(id);
}

function lookFor(stroke: Stroke, es: EvaluatedStroke | undefined, ctx: ModifierContext): Look | undefined {
  return ctx.scene.looks.get(stroke.look) ?? (es?.layer.look ? ctx.scene.looks.get(es.layer.look as Id) : undefined) ?? ctx.scene.looks.get(ctx.doc.settings.defaultLook);
}

const GRAIN: Record<string, number> = { hold: 0, flow: 1, boil: 2, loop: 3 };

function particleStyle(look: Look | undefined) {
  return look?.styles.find((s) => s.type === 'particles' && s.enabled !== false);
}

function active(stroke: Stroke, ctx: ModifierContext): { f: DepthFrame; es?: EvaluatedStroke; look?: Look } | null {
  const f = depthFrame(ctx.scene);
  if (!f.enabled) return null;
  const es = esOf(ctx.scene, stroke.id);
  const look = lookFor(stroke, es, ctx);
  if (!strokeDepthOn(stroke, es?.layer, look)) return null;
  return { f, es, look };
}

/** Shade baked samples (in place). Exported for tests. */
export function depthShadeBaked(data: Float32Array, count: number, model: ArrayLike<number>, f: DepthFrame, opts: { particles: boolean; focus: number; seed: number }): void {
  const M = model;
  const sample = { rgb: [0, 0, 0], opacity: 1, width: 1, density: 1 };
  for (let i = 0; i < count; i++) {
    const o = i * SAMPLE_FLOATS;
    const x = data[o + S_POS], y = data[o + S_POS + 1], z = data[o + S_POS + 2];
    const p = [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
    const zr = depthRamp(rampDistance(f, p), f.near, f.far, f.curve);
    sample.rgb[0] = data[o + S_COLOR]; sample.rgb[1] = data[o + S_COLOR + 1]; sample.rgb[2] = data[o + S_COLOR + 2];
    sample.opacity = data[o + S_OPACITY]; sample.width = data[o + S_WIDTH]; sample.density = data[o + S_DENSITY];
    shadeSample(zr, f.look, sample);
    let scatter = data[o + S_SCATTER];
    let dotSize = data[o + S_DOTSIZE];
    if (f.vignette > 0) {
      const ndc = frameNdc(f, p);
      if (ndc) {
        const v = vignetteAt(ndc[0], ndc[1], f.vignette);
        scatter += v * sample.width;
        sample.density *= 1 - 0.6 * v;
        sample.opacity *= 1 - 0.5 * v;
      }
    }
    if (f.loose) {
      const L = f.loose;
      const e = loosenessAt(p, L.center, L.radius, L.edge, L.looseness);
      if (e > 0) {
        scatter += e * L.jitter;
        const d = curlDrift(p, opts.seed);
        p[0] += d[0] * e * L.drift; p[1] += d[1] * e * L.drift; p[2] += d[2] * e * L.drift;
        // back to stroke-local (translation-free inverse via the model's columns; uniform scale assumed)
        const s2 = M[0] * M[0] + M[1] * M[1] + M[2] * M[2] || 1;
        const dx = d[0] * e * L.drift, dy = d[1] * e * L.drift, dz = d[2] * e * L.drift;
        data[o + S_POS] += (M[0] * dx + M[1] * dy + M[2] * dz) / s2;
        data[o + S_POS + 1] += (M[4] * dx + M[5] * dy + M[6] * dz) / s2;
        data[o + S_POS + 2] += (M[8] * dx + M[9] * dy + M[10] * dz) / s2;
      }
    }
    if (f.dof) {
      const viewDepth = (p[0] - f.cam.pos[0]) * f.cam.fwd[0] + (p[1] - f.cam.pos[1]) * f.cam.fwd[1] + (p[2] - f.cam.pos[2]) * f.cam.fwd[2];
      const a = dofAmplitude(p, f.dof, viewDepth, opts.focus);
      if (opts.particles) {
        if (f.dof.conserve && a.amp > 0) {
          // ink spread over a wider area: opacity ~ line width / spread width
          const w = Math.max(1e-6, sample.width);
          sample.opacity *= w / (w + 2 * a.amp);
        }
        if (f.dof.sizeGrowth > 0) dotSize *= 1 + f.dof.sizeGrowth * a.falloff;
      } else {
        // ribbons / plain lines cannot scatter: opacity falloff by the same value
        sample.opacity *= 1 / (1 + a.falloff * Math.min(1, opts.focus));
      }
    }
    data[o + S_COLOR] = sample.rgb[0]; data[o + S_COLOR + 1] = sample.rgb[1]; data[o + S_COLOR + 2] = sample.rgb[2];
    data[o + S_OPACITY] = Math.max(0, Math.min(1, sample.opacity));
    data[o + S_WIDTH] = Math.max(0, sample.width);
    data[o + S_DENSITY] = Math.max(0, sample.density);
    data[o + S_SCATTER] = scatter;
    data[o + S_DOTSIZE] = dotSize;
  }
}

/**
 * Depth shading for live (pen) samples [from, to): a shaded copy (the builder keeps the raw samples),
 * or null when depth effects are off for this stroke. `stub` stands in for the stroke (engine.ts).
 */
export function shadeLiveSamples(stub: Stroke, ctx: ModifierContext, model: ArrayLike<number>, data: Float32Array, from: number, to: number): Float32Array | null {
  if (to <= from) return null;
  const a = active(stub, ctx);
  if (!a || !a.f.cpu) return null;
  const out = data.slice(from * SAMPLE_FLOATS, to * SAMPLE_FLOATS);
  depthShadeBaked(out, to - from, model, a.f, { particles: !!particleStyle(a.look), focus: lookFocus(a.look), seed: stub.seed >>> 0 });
  return out;
}

registerModifier({
  id: 'depthfx',
  dynamic: 'depth',
  label: 'Depth effects',
  order: 900,
  appliesTo(stroke, ctx) {
    const a = active(stroke, ctx);
    if (a?.f.dof) {
      const ps = particleStyle(a.look);
      const mode = ps ? GRAIN[String(readParam(ps, 'style:particles', 'grain.mode') ?? 'hold')] ?? 0 : 0;
      const hold = ps ? Number(readParam(ps, 'style:particles', 'grain.hold') ?? 2) : 2;
      dotInfo.set(stroke, { frame: a.f, mul: lookFocus(a.look), grain: mode + 10 * Math.max(1, Math.round(hold)) });
    } else dotInfo.delete(stroke);
    const on = !!a && a.f.cpu;
    return on || bakedKey.has(stroke.id);
  },
  timeDependent(stroke, ctx) {
    const a = active(stroke, ctx);
    const key = a && a.f.cpu ? a.f.key + '|' + (a.look?.id ?? '') : '';
    return (bakedKey.get(stroke.id) ?? '') !== key;
  },
  displace(baked, stroke, ctx) {
    const a = active(stroke, ctx);
    if (!a || !a.f.cpu) {
      bakedKey.delete(stroke.id);
      return;
    }
    bakedKey.set(stroke.id, a.f.key + '|' + (a.look?.id ?? ''));
    const model = (a.es?.model ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) as ArrayLike<number>;
    depthShadeBaked(baked.data, baked.count, model, a.f, { particles: !!particleStyle(a.look), focus: lookFocus(a.look), seed: stroke.seed >>> 0 });
  },
  wgsl: { fn: 'pdDof', code: DOF_WGSL },
});

// ---- particle stage: one global record per frame + stroke vec4 23 .y .z .w
let gen: { table: StrokeParamTable; generation: number; frame: DepthFrame; slot: number } | null = null;

function globalSlot(table: StrokeParamTable, f: DepthFrame): number {
  if (gen && gen.table === table && gen.generation === table.generation && gen.frame === f) return gen.slot;
  const slot = table.reserve(1);
  const d = table.data, o = slot * STROKE_PARAM_FLOATS, D = f.dof!;
  d.set([...D.focusPoint, 1, ...D.focusNormal, D.nearRange, D.farRange, D.amountFar, D.amountNear, D.maxSpread,
    D.minJiggle, D.refDistance, D.spread, D.bokeh, ...f.cam.right, 0, ...f.cam.up, 0, ...f.cam.pos, 0, ...f.cam.fwd, 0], o);
  gen = { table, generation: table.generation, frame: f, slot };
  return slot;
}

registerParamExtension({
  id: 'depthfx',
  dynamic: 'depth',
  needsSlot: (stroke) => !!dotInfo.get(stroke)?.frame.dof,
  pack(table, slot, stroke) {
    const info = dotInfo.get(stroke);
    if (!info?.frame.dof) return;
    const g = globalSlot(table, info.frame);
    const o = slot * STROKE_PARAM_FLOATS + 23 * 4;
    table.data[o + 1] = info.mul;
    table.data[o + 2] = info.grain;
    table.data[o + 3] = g;
  },
});
