import { describe, expect, it } from 'vitest';
import { stepSize } from './brushSize';

describe('brush size stepping', () => {
  it('steps about 10% per press, finer below 10', () => {
    expect(stepSize(20, 1, 0.1, 500)).toBe(22);
    expect(stepSize(20, -1, 0.1, 500)).toBe(18);
    expect(stepSize(5, 1, 0.1, 500)).toBe(5.5);
    expect(stepSize(1, -1, 0.1, 500)).toBe(0.9);
  });
  it('always moves and is clamped to the range', () => {
    expect(stepSize(0.1, 1, 0.1, 500)).toBeGreaterThan(0.1);
    expect(stepSize(0.1, -1, 0.1, 500)).toBe(0.1);
    expect(stepSize(500, 1, 0.1, 500)).toBe(500);
    expect(stepSize(10, -1, 0.1, 500)).toBeLessThan(10);
    expect(stepSize(10, 1, 0.1, 500)).toBe(11);
  });
  it('up then down returns close to the start', () => {
    let v = 10;
    for (let i = 0; i < 5; i++) v = stepSize(v, 1, 0.1, 500);
    for (let i = 0; i < 5; i++) v = stepSize(v, -1, 0.1, 500);
    expect(Math.abs(v - 10)).toBeLessThan(1.01);
  });
});
