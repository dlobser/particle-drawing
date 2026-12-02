/**
 * Regression: time-driven forces keep evolving through the whole timeline (owner report "noise stops
 * running before the end of the timeline"). Covers the force maths, the age table and the cache keys.
 */
import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { identityTransform, type SceneNode } from '../../core';
import { evalForce, type PointInfo, type V3 } from './math';
import { packRecord } from './prepare';
import { AGE_TABLE, ageAt } from './age';
import { runKey, type Run } from '../tilecache/deps';

function rec(fields: Record<string, unknown>) {
  const n = { id: 'f', type: 'force', name: 'F', parent: null, transform: identityTransform(), shape: 'infinite', falloff: 'none', ...fields } as SceneNode;
  return packRecord(n, mat4.create(), 1, 1);
}
const info = (age: number): PointInfo => ({ u: 0.5, age, tangent: [1, 0, 0], normal: [0, 0, 1] });
const p: V3 = [120, -40, 0];
const fps = 24;
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('time-driven forces evolve through the timeline', () => {
  const kinds: Record<string, unknown>[] = [
    { kind: 'noise', strength: 25, frequency: 0.008, speed: 0.3, octaves: 2 },
    { kind: 'noise', strength: 25, frequency: 0.008, speed: 0.3, octaves: 2, noiseType: 'simplex' },
    { kind: 'drift', strength: 20, frequency: 0.006, speed: 0.15, focusRadius: 0 },
    { kind: 'wind', strength: 40, gust: 0.6, gustFreq: 0.5 },
    { kind: 'wave', strength: 12, wavelength: 120, speed: 1 },
  ];
  for (const k of kinds) {
    for (const timing of ['origin', 'afterDrawn']) {
      it(`${k.kind}${k.noiseType ? ` ${k.noiseType}` : ''} (${timing}) differs at frames 0, 100, 239 and past 239`, () => {
        const r = rec({ ...k, timing });
        const at = (t: number) => evalForce(r, 0, p, t, fps, info(t / fps + 50));
        const d0 = at(0), d100 = at(100), d239 = at(239), d400 = at(400);
        expect(dist(d0, d100)).toBeGreaterThan(1e-3);
        expect(dist(d100, d239)).toBeGreaterThan(1e-3);
        expect(dist(d239, d400)).toBeGreaterThan(1e-3);
        // consecutive late frames still move
        expect(dist(at(238), at(239))).toBeGreaterThan(1e-5);
      });
    }
  }

  it('the age table never clamps time: age keeps growing after the table and after the drawing', () => {
    const table = new Float32Array(AGE_TABLE).fill(0);
    for (const u of [0, 0.5, 1]) {
      expect(ageAt(table, u, 239, fps)).toBeCloseTo(239 / fps);
      expect(ageAt(table, u, 4800, fps)).toBeCloseTo(200);
    }
    // origin timing ignores the age entirely: same displacement for any age
    const r = rec({ kind: 'noise', strength: 25, frequency: 0.008, speed: 0.3, timing: 'origin' });
    expect(evalForce(r, 0, p, 239, fps, info(0.1))).toEqual(evalForce(r, 0, p, 239, fps, info(1e6)));
  });

  it('a time-varying cached run gets a different key on every frame', () => {
    const run: Run = { kind: 'cached', ids: ['a'], hashes: ['h'], frameDependent: true, cost: 1 };
    const keys = new Set<string>();
    for (let f = 0; f < 480; f++) keys.add(runKey(0, run, f));
    expect(keys.size).toBe(480);
    // a still run keeps one image
    expect(runKey(0, { ...run, frameDependent: false }, 3)).toBe(runKey(0, { ...run, frameDependent: false }, 400));
  });
});
