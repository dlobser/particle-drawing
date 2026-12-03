import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { identityTransform, type Look, type SceneNode, type Stroke } from '../../core';
import { packRecord } from '../forces/prepare';
import { AGE_TABLE, NEVER } from '../forces/age';
import { particleForcesTimeDependent, strokeTimeDependence, type ForceRecordLike } from './timeDependence';

const force = (fields: Record<string, unknown>) => ({
  rec: packRecord({ id: 'f', type: 'force', name: 'F', parent: null, transform: identityTransform(), shape: 'infinite', falloff: 'none', timing: 'origin', ...fields } as SceneNode, mat4.create(), 1, 1),
  o: 0,
});
const stroke = { id: 's', kind: 'ink', surface: 'p', look: 'l', color: [0, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {} } as unknown as Stroke;
const holdLook = { id: 'l', name: 'L', styles: [{ type: 'particles', grain: { mode: 'hold' } }] } as unknown as Look;
/** Draw-on over frames 0..40 (head times along the stroke), finished long before t. */
const ages = Float32Array.from({ length: AGE_TABLE }, (_, i) => (40 * i) / (AGE_TABLE - 1));
type In = { look?: Look; stroke?: Stroke; particleForces?: ForceRecordLike[]; ages?: ArrayLike<number>; time?: number; otherExtensions?: boolean };
/** Same wiring as the engine: the forces extension answers from its forces, other extensions always. */
const dep = (o: In) => {
  const forces = o.particleForces ?? [];
  const extensions = [
    ...(forces.length ? [{ id: 'forces', timeDependent: () => particleForcesTimeDependent(forces, o.ages ?? ages, o.time ?? 200, 24) }] : []),
    ...(o.otherExtensions ? [{ id: 'depthfx' }] : []),
  ];
  return strokeTimeDependence({ look: o.look ?? holdLook, stroke: o.stroke ?? stroke, extensions }).frameDependent;
};

describe('strokeTimeDependence', () => {
  it('still stroke, hold grain, no forces: not frame-dependent', () => {
    expect(dep({})).toBe(false);
  });

  it('shape keys: frame-dependent only strictly between the first and the last key', () => {
    const keyed = { ...stroke, __shapeRange: [6, 20] } as Stroke;
    const at = (time: number) => strokeTimeDependence({ look: holdLook, stroke: keyed, extensions: [], time }).frameDependent;
    expect(at(0)).toBe(false);
    expect(at(6)).toBe(false);
    expect(at(12)).toBe(true);
    expect(at(19.5)).toBe(true);
    expect(at(20)).toBe(false);
    expect(at(80)).toBe(false);
  });

  it('a static force (speed 0, origin timing) keeps the stroke cacheable across frames', () => {
    expect(dep({ particleForces: [force({ kind: 'noise', strength: 25, speed: 0 })] })).toBe(false);
    expect(dep({ particleForces: [force({ kind: 'gravity', strength: 40 })] })).toBe(false);
    expect(dep({ particleForces: [force({ kind: 'wave', strength: 12, speed: 0, pulse: 0 })] })).toBe(false);
  });

  it('forces with a time term make it frame-dependent after the draw-on finished (frame 200, keys ended at 40)', () => {
    for (const f of [
      { kind: 'noise', strength: 25, speed: 0.3 },
      { kind: 'drift', strength: 20, speed: 0.15 },
      { kind: 'wind', strength: 40, gust: 0.6, gustFreq: 0.5 },
      { kind: 'wave', strength: 12, speed: 1 },
      { kind: 'wave', strength: 12, speed: 0, pulse: 1 },
      { kind: 'swirl', strength: 60, angularSpeed: 30 },
      { kind: 'torus', strength: 60, shimmer: 5, speed: 1 },
      { kind: 'burst', strength: 100 },
    ]) expect(dep({ particleForces: [force(f)] })).toBe(true);
  });

  it('after drawn ramp: moving inside delay..delay+rise, settled after it', () => {
    const f = force({ kind: 'gravity', strength: 40, timing: 'afterDrawn', delay: 0, rise: 1 });
    expect(dep({ particleForces: [f], time: 30 })).toBe(true); // places still ramping
    expect(dep({ particleForces: [f], time: 200 })).toBe(false); // every place settled
    const never = new Float32Array(AGE_TABLE).fill(NEVER);
    expect(dep({ particleForces: [f], ages: never, time: 30 })).toBe(false);
  });

  it('age as travel keeps growing forever for flow kinds', () => {
    const f = force({ kind: 'noise', strength: 25, speed: 0, timing: 'travel' });
    expect(dep({ particleForces: [f], time: 2000 })).toBe(true);
  });

  it('looks, dashes and other extensions', () => {
    const flow = { ...holdLook, styles: [{ type: 'particles', grain: { mode: 'flow' } }] } as unknown as Look;
    expect(dep({ look: flow })).toBe(true);
    expect(dep({ stroke: { ...stroke, dash: { enabled: true, speed: 2 } } as Stroke })).toBe(true);
    expect(dep({ otherExtensions: true })).toBe(true);
  });
});
