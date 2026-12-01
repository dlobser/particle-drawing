import { describe, expect, it } from 'vitest';
import { evaluateTrack, evaluateTrackObject, keySlope, oklabToRgba, rgbaToOklab, type Keyframe } from './keyframes';

const lin = (t: number, v: number): Keyframe => ({ t, v, in: 'linear', out: 'linear' });

describe('keyframe extrapolation', () => {
  const keys = [lin(0, 0), lin(10, 10)];
  it('hold is the default', () => {
    expect(evaluateTrackObject({ keys }, 20)).toBe(10);
    expect(evaluateTrackObject({ keys }, -5)).toBe(0);
  });
  it('loop repeats the cycle', () => {
    expect(evaluateTrackObject({ keys, post: 'loop' }, 13)).toBeCloseTo(3);
    expect(evaluateTrackObject({ keys, pre: 'loop' }, -3)).toBeCloseTo(7);
  });
  it('loop with offset accumulates the change per cycle', () => {
    expect(evaluateTrackObject({ keys, post: 'loopOffset' }, 13)).toBeCloseTo(13);
    expect(evaluateTrackObject({ keys, pre: 'loopOffset' }, -3)).toBeCloseTo(-3);
  });
  it('ping-pong mirrors odd cycles', () => {
    expect(evaluateTrackObject({ keys, post: 'pingPong' }, 13)).toBeCloseTo(7);
    expect(evaluateTrackObject({ keys, post: 'pingPong' }, 23)).toBeCloseTo(3);
  });
  it('linear continues the end slope', () => {
    expect(evaluateTrackObject({ keys, post: 'linear' }, 15)).toBeCloseTo(15);
    expect(evaluateTrackObject({ keys, pre: 'linear' }, -2)).toBeCloseTo(-2);
  });
});

describe('tangent modes', () => {
  it('smooth may overshoot, autoClamped does not', () => {
    const base: Keyframe[] = [{ t: 0, v: 0 }, { t: 1, v: 10 }, { t: 10, v: 11 }];
    const smooth = base.map((k) => ({ ...k, in: 'smooth' as const, out: 'smooth' as const }));
    let maxS = -Infinity, maxC = -Infinity;
    for (let t = 1; t <= 10; t += 0.1) {
      maxS = Math.max(maxS, evaluateTrack(smooth, t) as number);
      maxC = Math.max(maxC, evaluateTrack(base, t) as number);
    }
    expect(maxC).toBeLessThanOrEqual(11 + 1e-9);
    expect(keySlope(smooth, 1, 'out')).toBeCloseTo(1.1);
  });
});

describe('weighted tangents', () => {
  it('equal 1/3 weights match the Hermite result', () => {
    const h: Keyframe[] = [{ t: 0, v: 0, out: 'free', outSlope: 2 }, { t: 6, v: 3, in: 'free', inSlope: 0 }];
    const w: Keyframe[] = h.map((k) => ({ ...k, weighted: true, inWeight: 1 / 3, outWeight: 1 / 3 }));
    for (const t of [0.5, 2, 3.3, 5.9]) expect(evaluateTrack(w, t) as number).toBeCloseTo(evaluateTrack(h, t) as number, 4);
  });
  it('longer handles change the shape and stay within the key range in time', () => {
    const w: Keyframe[] = [
      { t: 0, v: 0, out: 'flat', weighted: true, outWeight: 0.9 },
      { t: 10, v: 1, in: 'flat', weighted: true, inWeight: 0.05 },
    ];
    const v = evaluateTrack(w, 5) as number;
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(0.5);
    expect(evaluateTrack(w, 10)).toBe(1);
  });
});

describe('oklab colour tracks', () => {
  it('round-trips colours', () => {
    const c = [0.8, 0.2, 0.4, 0.5];
    const back = oklabToRgba(rgbaToOklab(c));
    back.forEach((x, i) => expect(x).toBeCloseTo(c[i], 4));
  });
  it('interpolates perceptually (midpoint differs from sRGB lerp, ends exact)', () => {
    const keys: Keyframe[] = [{ t: 0, v: [1, 0, 0, 1], out: 'linear' }, { t: 10, v: [0, 0, 1, 1], in: 'linear' }];
    const mid = evaluateTrackObject({ keys, space: 'oklab' }, 5) as number[];
    expect(mid[3]).toBe(1);
    expect(mid[0]).toBeGreaterThan(0.5); // brighter than the muddy sRGB midpoint
    const end = evaluateTrackObject({ keys, space: 'oklab' }, 10) as number[];
    expect(end[2]).toBeCloseTo(1, 4);
  });
});
