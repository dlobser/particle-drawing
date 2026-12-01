import { describe, expect, it } from 'vitest';
import { hsvToRgb, parseHex, pixelToRgba, pushRecent, rgbToHsv, svToTriangle, toHex, triangleToSv } from './color';

describe('colour maths', () => {
  it('round-trips HSV and RGB', () => {
    for (const c of [[1, 0, 0], [0.2, 0.6, 0.3], [0.5, 0.5, 0.5], [0.1, 0.2, 0.9], [1, 1, 0]] as const) {
      const [h, s, v] = rgbToHsv(c[0], c[1], c[2]);
      const back = hsvToRgb(h, s, v);
      back.forEach((x, i) => expect(x).toBeCloseTo(c[i], 6));
    }
    expect(rgbToHsv(0, 1, 0)[0]).toBeCloseTo(120);
  });

  it('parses and prints hex', () => {
    expect(parseHex('#ff8000')).toEqual([1, 128 / 255, 0, 1]);
    expect(parseHex('0f0')).toEqual([0, 1, 0, 1]);
    expect(parseHex('nope')).toBeNull();
    expect(toHex([1, 0.5, 0])).toBe('#ff8000');
  });

  it('keeps recent colours unique, newest first, bounded', () => {
    let l = pushRecent([], [1, 0, 0, 1]);
    l = pushRecent(l, [0, 1, 0, 1]);
    l = pushRecent(l, [1, 0, 0, 1]);
    expect(l).toEqual([[1, 0, 0, 1], [0, 1, 0, 1]]);
    for (let i = 0; i < 30; i++) l = pushRecent(l, [i / 30, 0, 0, 1], 5);
    expect(l).toHaveLength(5);
  });

  it('maps saturation/value to the triangle and back', () => {
    for (const [s, v] of [[1, 1], [0, 1], [0.5, 0.5], [0.3, 0.8]]) {
      const [x, y] = svToTriangle(40, s, v, 100);
      const [s2, v2] = triangleToSv(40, x, y, 100);
      expect(v2).toBeCloseTo(v, 6);
      expect(s2).toBeCloseTo(s, 6);
    }
    // outside points clamp into the triangle
    const [s3, v3] = triangleToSv(0, 500, 0, 100);
    expect(s3).toBeCloseTo(1, 6);
    expect(v3).toBeCloseTo(1, 6);
  });

  it('reads bgra / rgba texels and un-premultiplies', () => {
    expect(pixelToRgba([0, 0, 255, 255], 'bgra8unorm')).toEqual([1, 0, 0, 1]);
    expect(pixelToRgba([255, 0, 0, 255], 'rgba8unorm')).toEqual([1, 0, 0, 1]);
    const c = pixelToRgba([0, 0, 102, 204], 'bgra8unorm');
    expect(c[0]).toBeCloseTo(0.5, 2);
  });
});
