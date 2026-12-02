import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { SAMPLE_FLOATS, S_COLOR, S_POS } from '../bake/layout';
import { smearBaked } from '../modifiers/smear.mod';
import { falloff, makePath, nearestOnPath, pickupAlongPath, smearPoint, type SmearParams, type SmearPath } from './math';
import type { SceneSmear } from './scene';

// straight smear path along +x from 0 to 200 on the z = 0 plane, radius 10, strength 0.5
const pts: number[] = [];
for (let i = 0; i <= 100; i++) pts.push(i * 2, 0, 0);
const path = makePath(pts, { radius: [10], strength: [0.5], load: [1], carried: [1, 0, 0] });
const prm = (o: Partial<SmearParams> = {}): SmearParams => ({ dragLength: 100, pinch: 1, turbulence: 0, falloff: 0, head: 1, seed: 1, ...o });

describe('smear maths', () => {
  it('falloff shapes', () => {
    expect(falloff(0, 0)).toBe(1);
    expect(falloff(1, 0)).toBe(0);
    expect(falloff(0.5, 1)).toBeCloseTo(0.5);
    expect(falloff(0.5, 0)).toBeCloseTo(0.5);
    expect(falloff(0.3, 3)).toBe(1);
  });

  it('nearest place on the path', () => {
    const n = nearestOnPath(path, [51, 3, 0]);
    expect(n.s0).toBeCloseTo(51);
    expect(n.d).toBeCloseTo(3);
  });

  it('carries a point on the path forward by strength x w x dragLength', () => {
    const r = smearPoint(path, prm(), [50, 0, 0]);
    expect(r.w).toBeCloseTo(1);
    expect(r.p[0]).toBeCloseTo(50 + 0.5 * 100);
    expect(r.p[1]).toBeCloseTo(0);
  });

  it('keeps the sideways offset (pinch 1) and scales it with pinch', () => {
    const d = 4;
    const w = falloff(d / 10, 0);
    const r = smearPoint(path, prm(), [50, -d, 0]);
    // s1 = 50 + 0.5 * w * 100; p' = (s1, -d); p_out = lerp(p, p', w)
    const s1 = 50 + 50 * w;
    expect(r.p[0]).toBeCloseTo(50 + (s1 - 50) * w);
    expect(r.p[1]).toBeCloseTo(-d);
    const pinched = smearPoint(path, prm({ pinch: 0 }), [50, -d, 0]);
    expect(Math.abs(pinched.p[1])).toBeLessThan(d);
  });

  it('does nothing outside the radius', () => {
    const r = smearPoint(path, prm(), [50, 12, 0]);
    expect(r.w).toBe(0);
    expect(r.p).toEqual([50, 12, 0]);
  });

  it('cannot carry past the head and is gated by reached(s0, head)', () => {
    // head at 0.3 -> 60 units: a point at 50 can only move to 60
    const r = smearPoint(path, prm({ head: 0.3 }), [50, 0, 0]);
    expect(r.p[0]).toBeCloseTo(60);
    // the head has not reached s0 = 100 yet: untouched
    const r2 = smearPoint(path, prm({ head: 0.3 }), [100, 0, 0]);
    expect(r2.w).toBe(0);
    expect(r2.p).toEqual([100, 0, 0]);
    // head 0: nothing moves
    expect(smearPoint(path, prm({ head: 0 }), [50, 0, 0]).p).toEqual([50, 0, 0]);
    // animating the head to 1 gives the draw-time result
    expect(smearPoint(path, prm({ head: 1 }), [50, 2, 0]).p).toEqual(smearPoint(path, prm(), [50, 2, 0]).p);
  });

  it('never carries past the end of the path', () => {
    const r = smearPoint(path, prm({ dragLength: 1000 }), [190, 0, 0]);
    expect(r.p[0]).toBeCloseTo(200);
  });

  it('tints by load x w', () => {
    const r = smearPoint(path, prm(), [50, 5, 0]);
    expect(r.tint).toBeCloseTo(falloff(0.5, 0));
  });

  it('pick-up mixes found colour and runs out', () => {
    const found = (i: number) => (i < 3 ? [1, 0, 0] : null);
    const { carried, load } = pickupAlongPath(10, () => 10, found, 0.5, 0.01);
    expect(carried[0]).toBe(1);
    expect(load[0]).toBeCloseTo(0.5);
    expect(load[2]).toBeGreaterThan(load[0]);
    expect(load[9]).toBeLessThan(load[2]);
    expect(load[9]).toBeCloseTo(Math.max(0, load[2] - 0.1 * 7));
  });
});

describe('degenerate smears (real pen: pressure 0 ends, duplicate points, taps)', () => {
  const finite = (p: ArrayLike<number>) => Array.from(p).every(Number.isFinite);
  const probe: [number, number, number][] = [[0, 0, 0], [1, 0.5, 0], [5, -3, 2], [50, 0, 0]];

  it('zero-length, single-point and duplicate-point paths leave points finite (and in place when degenerate)', () => {
    const paths = [
      makePath([5, 5, 0, 5, 5, 0, 5, 5, 0], { radius: [10], strength: [0.6] }),
      makePath([5, 5, 0], { radius: [10], strength: [0.6] }),
      makePath([0, 0, 0, 0, 0, 0, 10, 0, 0, 10, 0, 0, 10, 0, 0, 20, 0, 0], { radius: [10], strength: [0.6] }),
      makePath([0, 0, 0, 1e-12, 0, 0], { radius: [10], strength: [0.6] }),
    ];
    for (const P of paths) {
      for (const p of probe) {
        const r = smearPoint(P, prm(), p);
        expect(finite(r.p)).toBe(true);
        expect(Number.isFinite(r.w) && Number.isFinite(r.tint)).toBe(true);
      }
    }
    expect(smearPoint(paths[0], prm(), [5, 5, 0]).p).toEqual([5, 5, 0]);
    expect(smearPoint(paths[1], prm(), [5, 5, 0]).w).toBe(0);
  });

  it('zero / NaN radius and strength, NaN head or drag, NaN input: no displacement, never NaN', () => {
    const zeroR = makePath(pts, { radius: [0], strength: [0.5] });
    expect(smearPoint(zeroR, prm(), [50, 0, 0]).p).toEqual([50, 0, 0]);
    const nanR = makePath(pts, { radius: [NaN], strength: [0.5] });
    expect(smearPoint(nanR, prm(), [50, 0, 0]).p).toEqual([50, 0, 0]);
    const nanS = makePath(pts, { radius: [10], strength: [NaN] });
    expect(finite(smearPoint(nanS, prm(), [50, 1, 0]).p)).toBe(true);
    for (const o of [{ head: NaN }, { dragLength: NaN }, { pinch: NaN }, { turbulence: NaN }, { dragLength: Infinity }]) {
      const r = smearPoint(path, prm(o), [50, 2, 0]);
      expect(finite(r.p)).toBe(true);
    }
    const r = smearPoint(path, prm(), [NaN, 0, 0]);
    expect(r.w).toBe(0);
    const nanPath = makePath([0, 0, 0, NaN, 0, 0, 20, 0, 0], { radius: [10], strength: [0.5] });
    expect(finite(smearPoint(nanPath, prm(), [5, 1, 0]).p)).toBe(true);
  });

  it('reveal head 0 leaves the target untouched, 1 applies it (replay)', () => {
    expect(smearPoint(path, prm({ head: 0 }), [50, 0, 0]).p).toEqual([50, 0, 0]);
    expect(smearPoint(path, prm({ head: 1 }), [50, 0, 0]).p[0]).toBeCloseTo(100);
  });
});

describe('smearBaked guard', () => {
  const sample = (x: number, y: number) => {
    const d = new Float32Array(SAMPLE_FLOATS);
    d[S_POS] = x; d[S_POS + 1] = y; d[S_COLOR] = 0.1; d[S_COLOR + 1] = 0.2; d[S_COLOR + 2] = 0.3;
    return d;
  };
  const sm = (P: SmearPath, affects: SceneSmear['affects'] = 'both'): SceneSmear =>
    ({ es: {} as SceneSmear['es'], index: 0, path: P, params: prm(), affects, tint: 1, sig: '' });

  it('displaces samples (stroke / both) and keeps them for particles, always finite', () => {
    for (const affects of ['stroke', 'both', 'particles'] as const) {
      const data = new Float32Array([...sample(50, 0), ...sample(60, 2), ...sample(500, 500)]);
      smearBaked(data, 3, mat4.create(), [sm(path, affects)]);
      expect(Array.from(data).every(Number.isFinite)).toBe(true);
      if (affects === 'particles') expect(data[S_POS]).toBe(50);
      else expect(data[S_POS]).toBeGreaterThan(50);
      expect(data[2 * SAMPLE_FLOATS + S_POS]).toBe(500);
      // carried colour tint (load 1, carried red) moves the colour, never NaN
      expect(data[S_COLOR]).toBeGreaterThan(0.1);
    }
  });

  it('degenerate smears and a singular model never write NaN positions', () => {
    const degenerate = [makePath([5, 5, 0, 5, 5, 0], { radius: [10], strength: [0.6] }), makePath([0, 0, 0, NaN, NaN, 0, 9, 0, 0], { radius: [NaN], strength: [NaN] })];
    for (const model of [mat4.create(), mat4.fromScaling(mat4.create(), [0, 0, 0])]) {
      const data = new Float32Array([...sample(5, 5), ...sample(50, 0)]);
      smearBaked(data, 2, model, [...degenerate.map((P) => sm(P)), sm(path)]);
      expect(Array.from(data).every(Number.isFinite)).toBe(true);
    }
  });
});
