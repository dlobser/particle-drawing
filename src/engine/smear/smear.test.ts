import { describe, expect, it } from 'vitest';
import { falloff, makePath, nearestOnPath, pickupAlongPath, smearPoint, type SmearParams } from './math';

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
