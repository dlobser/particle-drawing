/**
 * "Does this stroke's picture change with time at this frame by itself?" - one answer for every cache
 * (image cache run keys, bake image keys). Everything that reaches the GPU through hashed data (baked
 * samples, model matrices, packed parameter blocks incl. the force table and fluid time) is already in
 * the stroke's dependency hash; what is NOT hashed is the frame time the shaders read (`F.time`):
 *  - the Look: grain flow / boil / loop, flipbooks, scrolling textures;
 *  - moving dashes (dash offset uses the time);
 *  - particle-stage forces whose displacement has a time term (noise / drift speed, wind gusts, wave
 *    speed or pulse, swirl / tornado / twist-string angular speed, torus / shell shimmer, burst, freeze)
 *    or whose timing ramp is still moving at this frame (after drawn: inside delay..delay+rise for some
 *    place; age as travel: forever once started). The age is computed on the GPU from F.time and the
 *    head-time table, so it keeps growing after a draw-on finished: a stroke whose own keys ended is
 *    still frame-dependent while such a force reaches it;
 *  - other parameter extensions (depth effects, fluid, smear) unless they say otherwise (`timeDependent`).
 * A stroke under a static force (no time term, origin timing or a settled ramp) is not frame-dependent,
 * so its cached image is reused across frames.
 */
import { lookIsTimeVarying, strokeIsTimeVarying } from '../bakeimage/records';
import { NEVER } from '../forces/age';
import { FLOW_KINDS, FORCE_KINDS, R_DELAY, R_KIND, R_P, R_RISE, R_TIMING, type ForceKind } from '../forces/record';
import { shapeRangeActive } from '../../core/tween/shapeKeys';
import type { Look, Stroke } from '../../core/types';

/** Particle-stage force record (packed, record.ts) as the shader sees it. */
export interface ForceRecordLike {
  rec: Float32Array;
  o?: number;
}

const P = (f: ForceRecordLike, i: number) => f.rec[(f.o ?? 0) + R_P + i];

/** The force's displacement has a term in t (independent of the age ramp). */
export function forceHasTimeTerm(f: ForceRecordLike): boolean {
  const o = f.o ?? 0;
  const kind = (FORCE_KINDS[Math.round(f.rec[o + R_KIND])] ?? 'gravity') as ForceKind;
  switch (kind) {
    case 'noise':
    case 'drift':
      return P(f, 1) !== 0;
    case 'wind':
      return P(f, 0) !== 0 && P(f, 1) !== 0;
    case 'wave':
      return P(f, 1) !== 0 || P(f, 5) !== 0;
    case 'swirl':
    case 'tornado':
      return P(f, 2) !== 0;
    case 'twistString':
      return P(f, 2) !== 0;
    case 'torus':
    case 'shell':
      return P(f, 1) !== 0 && P(f, 2) !== 0;
    case 'field':
      // scroll / rotation read F.time; the grids themselves (painted or per-frame) are hashed data
      return P(f, 2) !== 0 || P(f, 3) !== 0 || P(f, 4) !== 0;
    case 'burst':
    case 'freeze':
      return true;
    default:
      return false;
  }
}

/** The timing ramp (after drawn / travel) changes between this frame and the next for some place. */
export function forceRampMoving(f: ForceRecordLike, ages: ArrayLike<number>, t: number, fps: number): boolean {
  const o = f.o ?? 0;
  const mode = Math.round(f.rec[o + R_TIMING]);
  if (mode === 0) return false;
  const kind = (FORCE_KINDS[Math.round(f.rec[o + R_KIND])] ?? 'gravity') as ForceKind;
  const delay = f.rec[o + R_DELAY] * fps;
  const rise = Math.max(f.rec[o + R_RISE], 1e-3) * fps;
  for (let i = 0; i < ages.length; i++) {
    if (ages[i] >= NEVER) continue;
    const a = t - ages[i];
    // a frame either side: motion blur sub-frames and the next frame must not reuse this image
    if (mode === 2 && FLOW_KINDS.has(kind)) {
      if (a + 1 >= delay) return true;
    } else if (a + 1 >= delay && a - 1 <= delay + rise) return true;
  }
  return false;
}

/** Particle-stage forces reaching a stroke make its picture change with F.time at this frame. */
export function particleForcesTimeDependent(forces: readonly ForceRecordLike[], ages: ArrayLike<number>, time: number, fps: number): boolean {
  return forces.some((f) => forceHasTimeTerm(f) || forceRampMoving(f, ages, time, fps));
}

export interface TimeDependenceInput {
  look: Look | undefined;
  stroke: Stroke;
  /**
   * Frame time. Shape keys (core/tween/shapeKeys.ts; the evaluated copy carries `__shapeRange` = first and
   * last key time) reach the GPU through the baked samples (hashed), so they never need the frame in the key
   * for correctness; strictly between the first and last key the stroke is still reported frame-dependent
   * (it changes every frame anyway: one image per frame), and outside that range the held shape keeps
   * reusing its cached image.
   */
  time?: number;
  /** Parameter extensions that give the stroke a slot this frame (reveal/table.ts); no `timeDependent` = always. */
  extensions: readonly { id: string; timeDependent?(stroke: Stroke): boolean }[];
}

export interface TimeDependence {
  frameDependent: boolean;
  /** Why (for debugging / the HUD). */
  reasons: string[];
}

/** The one answer used by the image cache run keys and the bake image keys. */
export function strokeTimeDependence(i: TimeDependenceInput): TimeDependence {
  const reasons: string[] = [];
  if (lookIsTimeVarying(i.look)) reasons.push('look');
  if (strokeIsTimeVarying(i.stroke)) reasons.push('dashes');
  for (const e of i.extensions) if (!e.timeDependent || e.timeDependent(i.stroke)) reasons.push(e.id);
  if (i.time !== undefined && shapeRangeActive(i.stroke.__shapeRange, i.time)) reasons.push('shape keys');
  return { frameDependent: reasons.length > 0, reasons };
}
