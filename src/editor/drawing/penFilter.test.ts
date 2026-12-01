import { describe, expect, it } from 'vitest';
import { calibratePressure, calibrationFromTest, PressureSmoother, Stabiliser } from './penFilter';

describe('stabiliser', () => {
  it('off passes points through', () => {
    const s = new Stabiliser('off');
    expect(s.push([3, 4])).toEqual([3, 4]);
    expect(s.push([10, 4])).toEqual([10, 4]);
  });

  it('light and heavy lag behind the pen, heavy more', () => {
    const l = new Stabiliser('light'), h = new Stabiliser('heavy');
    l.push([0, 0]);
    h.push([0, 0]);
    const a = l.push([100, 0])!, b = h.push([100, 0])!;
    expect(a[0]).toBeGreaterThan(b[0]);
    expect(a[0]).toBeLessThan(100);
    expect(l.catchesUp).toBe(true);
  });

  it('pull-string keeps the tip at string length behind the pen', () => {
    const s = new Stabiliser('pullString', 30);
    s.push([0, 0]);
    expect(s.push([20, 0])).toBeNull(); // string slack
    expect(s.push([100, 0])).toEqual([70, 0]);
    expect(s.push([95, 10])).toBeNull();
    const p = s.push([70, 100])!;
    expect(Math.hypot(70 - p[0], 100 - p[1])).toBeCloseTo(30, 6);
    expect(s.catchesUp).toBe(false);
  });
});

describe('pressure', () => {
  it('calibration from a soft / hard press test', () => {
    const c = calibrationFromTest(0.1, 0.6);
    expect(calibratePressure(c, 0)).toBe(0);
    expect(calibratePressure(c, 0.1)).toBeCloseTo(0.25);
    expect(calibratePressure(c, 0.6)).toBeCloseTo(1);
    expect(calibratePressure(c, 0.9)).toBeCloseTo(1);
    expect(calibratePressure(null, 0.42)).toBe(0.42);
  });

  it('smoothing follows slowly, off follows exactly', () => {
    const off = new PressureSmoother(0), on = new PressureSmoother(0.8);
    off.push(0);
    on.push(0);
    expect(off.push(1)).toBe(1);
    const v = on.push(1);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(0.5);
  });
});
