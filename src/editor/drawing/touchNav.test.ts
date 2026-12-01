import { describe, expect, it } from 'vitest';
import { twoFingerDelta } from './touchNav';

describe('two-finger gesture', () => {
  it('separates pan, pinch and twist', () => {
    const pan = twoFingerDelta([0, 0], [100, 0], [10, 5], [110, 5]);
    expect([pan.dx, pan.dy, pan.scale, pan.angle]).toEqual([10, 5, 1, 0]);
    const pinch = twoFingerDelta([0, 0], [100, 0], [-50, 0], [150, 0]);
    expect(pinch.scale).toBeCloseTo(2);
    expect(pinch.dx).toBeCloseTo(0);
    const twist = twoFingerDelta([-50, 0], [50, 0], [0, -50], [0, 50]);
    expect(twist.angle).toBeCloseTo(Math.PI / 2);
    expect(twist.scale).toBeCloseTo(1);
    // wraps across +-180 degrees
    const wrap = twoFingerDelta([0, 0], [-100, 1], [0, 0], [-100, -1]);
    expect(Math.abs(wrap.angle)).toBeLessThan(0.1);
  });
});
