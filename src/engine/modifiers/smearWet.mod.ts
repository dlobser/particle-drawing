/**
 * Wet brush tint and Bleed (spec "smear", Wet brush and later fluid options), bake stage:
 *  - wet: strokes with `wet.amount` > 0 and carriedR/G/B + load channels (captured by the wet brush)
 *    are tinted toward the picked-up colour by load x amount.
 *  - bleed: Looks with `bleed.amount` > 0 widen scatter (x line width) over the first `bleed.frames`
 *    frames after the stroke's drawing starts (cross-section softening is not done).
 */
import { readParam } from '../../core/properties/resolve';
import type { Look, Stroke } from '../../core/types';
import { ChannelReader } from '../bake/bakeStroke';
import { SAMPLE_FLOATS, S_COLOR, S_SCATTER, S_WIDTH } from '../bake/layout';
import type { EvaluatedScene } from '../evaluate';
import { registerModifier, type ModifierContext } from './registry';

const wetAmount = (s: Stroke) => Number(readParam(s as unknown as Record<string, unknown>, 'stroke', 'wet.amount') ?? 0);

registerModifier({
  id: 'smearWet',
  label: 'Wet brush',
  order: 6,
  appliesTo: (stroke) => stroke.kind !== 'smear' && wetAmount(stroke) > 0 && !!stroke.channels?.carriedR,
  displace(baked, stroke) {
    const k = Math.min(1, wetAmount(stroke));
    const ch = new ChannelReader(stroke.channels);
    const d = baked.data;
    for (let i = 0; i < baked.count; i++) {
      const u = baked.count > 1 ? i / (baked.count - 1) : 0;
      const t = Math.max(0, Math.min(1, ch.read('load', u))) * k;
      if (t <= 0) continue;
      const o = i * SAMPLE_FLOATS;
      const c = [ch.read('carriedR', u), ch.read('carriedG', u), ch.read('carriedB', u)];
      for (let j = 0; j < 3; j++) d[o + S_COLOR + j] += (c[j] - d[o + S_COLOR + j]) * t;
    }
  },
});

function lookOf(stroke: Stroke, ctx: ModifierContext): Look | undefined {
  return ctx.scene.looks.get(stroke.look) ?? ctx.scene.looks.get(ctx.doc.settings.defaultLook);
}

/** Frames since the stroke's drawing started at this time (Infinity if unknown). */
function ageOf(stroke: Stroke, scene: EvaluatedScene): number {
  const es = scene.strokes.find((e) => e.stroke.id === stroke.id);
  const d = es?.layer.drawings.find((dr) => dr.strokes.includes(stroke.id) && dr.start <= scene.frame && scene.frame < dr.start + dr.length);
  return d ? scene.time - d.start : Infinity;
}

const bleedOf = (look: Look | undefined) => {
  if (!look) return { amount: 0, frames: 12 };
  const L = look as unknown as Record<string, unknown>;
  return { amount: Number(readParam(L, 'look', 'bleed.amount') ?? 0), frames: Math.max(1, Number(readParam(L, 'look', 'bleed.frames') ?? 12)) };
};

/** Bleed factor 0..1 at an age (frames): eases in over `frames`. */
export function bleedFactor(age: number, frames: number): number {
  if (!Number.isFinite(age)) return 1;
  const t = Math.max(0, Math.min(1, age / frames));
  return t * t * (3 - 2 * t);
}

registerModifier({
  id: 'bleed',
  dynamic: 'smear',
  label: 'Bleed',
  order: 7,
  appliesTo: (stroke, ctx) => stroke.kind !== 'smear' && bleedOf(lookOf(stroke, ctx)).amount > 0,
  timeDependent: (stroke, ctx) => ageOf(stroke, ctx.scene) <= bleedOf(lookOf(stroke, ctx)).frames + 1,
  displace(baked, stroke, ctx) {
    const b = bleedOf(lookOf(stroke, ctx));
    const f = bleedFactor(ageOf(stroke, ctx.scene), b.frames) * b.amount;
    if (f <= 0) return;
    const d = baked.data;
    for (let i = 0; i < baked.count; i++) {
      const o = i * SAMPLE_FLOATS;
      d[o + S_SCATTER] += f * d[o + S_WIDTH] * 0.5;
    }
  },
});
