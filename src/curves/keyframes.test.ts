import { describe, expect, it } from 'vitest';
import { evaluateTrack, type Keyframe } from './keyframes';

describe('keyframe tracks', () => {
  it('holds before the first and after the last key', () => {
    const k: Keyframe[] = [{ t: 10, v: 1 }, { t: 20, v: 3 }];
    expect(evaluateTrack(k, 0)).toBe(1);
    expect(evaluateTrack(k, 30)).toBe(3);
    expect(evaluateTrack([], 5)).toBeUndefined();
  });

  it('linear tangents interpolate linearly', () => {
    const k: Keyframe[] = [{ t: 0, v: 0, out: 'linear' }, { t: 10, v: 10, in: 'linear' }];
    expect(evaluateTrack(k, 2.5)).toBeCloseTo(2.5);
    expect(evaluateTrack(k, 7)).toBeCloseTo(7);
  });

  it('stepped holds the value until the next key', () => {
    const k: Keyframe[] = [{ t: 0, v: 0, out: 'stepped' }, { t: 10, v: 5 }];
    expect(evaluateTrack(k, 9.99)).toBe(0);
    expect(evaluateTrack(k, 10)).toBe(5);
  });

  it('auto and flat ends ease in and out (symmetric about the midpoint)', () => {
    const k: Keyframe[] = [{ t: 0, v: 0 }, { t: 10, v: 1 }];
    expect(evaluateTrack(k, 5)).toBeCloseTo(0.5);
    expect(evaluateTrack(k, 1) as number).toBeLessThan(0.1);
    const f: Keyframe[] = [{ t: 0, v: 0, out: 'flat' }, { t: 10, v: 1, in: 'flat' }];
    expect(evaluateTrack(f, 2)).toBeCloseTo(evaluateTrack(k, 2) as number);
  });

  it('auto does not overshoot at an extremum', () => {
    const k: Keyframe[] = [{ t: 0, v: 0 }, { t: 10, v: 5 }, { t: 20, v: 0 }];
    for (let t = 0; t <= 20; t += 0.5) expect(evaluateTrack(k, t) as number).toBeLessThanOrEqual(5 + 1e-9);
  });

  it('auto is smooth through monotone interior keys', () => {
    const k: Keyframe[] = [{ t: 0, v: 0 }, { t: 10, v: 5 }, { t: 20, v: 10 }];
    const eps = 1e-4;
    const left = ((evaluateTrack(k, 10) as number) - (evaluateTrack(k, 10 - eps) as number)) / eps;
    const right = ((evaluateTrack(k, 10 + eps) as number) - (evaluateTrack(k, 10) as number)) / eps;
    expect(left).toBeCloseTo(right, 2);
    expect(left).toBeCloseTo(0.5, 2);
  });

  it('free tangents use explicit slopes', () => {
    const k: Keyframe[] = [{ t: 0, v: 0, out: 'free', outSlope: 1 }, { t: 1, v: 0, in: 'free', inSlope: 1 }];
    const eps = 1e-5;
    expect((evaluateTrack(k, eps) as number) / eps).toBeCloseTo(1, 3);
  });

  it('evaluates vector values per component', () => {
    const k: Keyframe[] = [{ t: 0, v: [0, 10], out: 'linear' }, { t: 2, v: [2, 30], in: 'linear' }];
    expect(evaluateTrack(k, 1)).toEqual([1, 20]);
  });
});
