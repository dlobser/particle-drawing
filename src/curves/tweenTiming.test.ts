import { describe, expect, it } from 'vitest';
import { interpolateSegment, segmentTangents, smoothTangent, steppedLocalTime, type TweenKeySide, type TweenKeyType } from './tweenTiming';
import { composeMaps, evalMap, invertMap, matchShapes, type ShapeSamples } from './tweenMatch';
import type { Vec3 } from './vec3';

const side = (type: TweenKeyType, speed?: number): TweenKeySide => ({ type, speed });

/** Value at frame f through keys (value, time, type) — the same lookup the layer tween does. */
function through(keys: { v: number; t: number; type: TweenKeyType }[], f: number): number {
  const i = keys.findIndex((k, j) => j < keys.length - 1 && f >= k.t && f <= keys[j + 1].t);
  const k1 = keys[i], k2 = keys[i + 1];
  return interpolateSegment(
    { v0: keys[i - 1]?.v, v1: k1.v, v2: k2.v, v3: keys[i + 2]?.v },
    { t0: keys[i - 1]?.t, t1: k1.t, t2: k2.t, t3: keys[i + 2]?.t },
    side(k1.type), side(k2.type), (f - k1.t) / (k2.t - k1.t),
  );
}

describe('tween timing', () => {
  const ball = (top: TweenKeyType) => [
    { v: 0, t: 0, type: 'linear' as TweenKeyType },
    { v: 100, t: 12, type: top },
    { v: 0, t: 24, type: 'linear' as TweenKeyType },
  ];

  it('bouncing ball: linear ground, smooth top = parabola, fast at the ground, still at the apex', () => {
    const y = (f: number) => through(ball('smooth'), f);
    for (let f = 0; f <= 12; f += 0.5) {
      const s = f / 12;
      expect(y(f)).toBeCloseTo(100 * (2 * s - s * s), 9);
    }
    const vel = (f: number) => (y(f + 0.01) - y(f - 0.01)) / 0.02;
    expect(Math.abs(vel(12))).toBeLessThan(1e-6);
    const v0 = (y(0.01) - y(0)) / 0.01;
    expect(v0).toBeGreaterThan(16);
    // speed decreases monotonically from ground to apex, symmetric on the way down
    let prev = Infinity;
    for (let f = 0.5; f < 12; f += 0.5) {
      const v = vel(f);
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(prev);
      prev = v;
      expect(y(24 - f)).toBeCloseTo(y(f), 9);
    }
    // maximal speed at the ground keys
    expect(Math.abs((y(24) - y(23.99)) / 0.01)).toBeGreaterThan(16);
  });

  it('a linear top makes a sharp corner and constant speed', () => {
    const y = (f: number) => through(ball('linear'), f);
    for (let f = 0; f <= 24; f++) expect(y(f)).toBeCloseTo(f <= 12 ? (100 * f) / 12 : (100 * (24 - f)) / 12, 9);
  });

  it('smooth keys are C1 and do not overshoot at extrema', () => {
    const keys = [
      { v: 0, t: 0, type: 'smooth' as TweenKeyType },
      { v: 30, t: 8, type: 'smooth' as TweenKeyType },
      { v: 80, t: 20, type: 'smooth' as TweenKeyType },
      { v: 10, t: 26, type: 'smooth' as TweenKeyType },
    ];
    const y = (f: number) => through(keys, f);
    // C1 at the interior keys
    for (const k of [8, 20]) {
      const left = (y(k) - y(k - 1e-4)) / 1e-4, right = (y(k + 1e-4) - y(k)) / 1e-4;
      expect(Math.abs(left - right)).toBeLessThan(1e-2);
    }
    // never above the maximum key (local extremum at t = 20) or below 0
    for (let f = 0; f <= 26; f += 0.25) {
      expect(y(f)).toBeLessThanOrEqual(80 + 1e-9);
      expect(y(f)).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('flat stops, hold steps, custom scales the smooth tangent, broken sides', () => {
    expect(segmentTangents({ v1: 0, v2: 10 }, { t1: 0, t2: 10 }, side('flat'), side('flat'))).toEqual([0, 0]);
    expect(interpolateSegment({ v1: 0, v2: 10 }, { t1: 0, t2: 10 }, side('hold'), side('smooth'), 0.99)).toBe(0);
    const m = smoothTangent(0, 10, 30, 10, 10);
    expect(m).toBeCloseTo(1.5);
    const [mc] = segmentTangents({ v0: 0, v1: 10, v2: 30 }, { t0: 0, t1: 10, t2: 20 }, side('custom', 2), side('flat'));
    expect(mc).toBeCloseTo(3);
    // linear out of a key, flat into the next: quadratic ease into the stop (m = 2 x secant)
    const [ml, mf] = segmentTangents({ v1: 0, v2: 10 }, { t1: 0, t2: 10 }, side('linear'), side('flat'));
    expect(ml).toBeCloseTo(2);
    expect(mf).toBe(0);
  });

  it('stepping holds each pose', () => {
    expect([0, 1, 2, 3, 4, 5].map((f) => steppedLocalTime(f, 2))).toEqual([0, 0, 2, 2, 4, 4]);
    expect(steppedLocalTime(5, 1)).toBe(5);
  });
});

function shape(pts: Vec3[], closed = false): ShapeSamples {
  // resample to even arc length (64 points)
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1];
  const out: Vec3[] = [];
  for (let k = 0; k < 64; k++) {
    const s = (L * k) / 63;
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < s) i++;
    const f = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
    out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f, 0]);
  }
  return { pts: out, closed, length: L };
}

const circle = (cx: number, cy: number, r: number, start = 0, dir = 1, n = 40): Vec3[] => {
  const p: Vec3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = start + (dir * 2 * Math.PI * i) / n;
    p.push([cx + r * Math.cos(a), cy + r * Math.sin(a), 0]);
  }
  return p;
};

describe('tween correspondence', () => {
  it('detects a reversed open stroke even when moved', () => {
    const a = shape([[0, 0, 0], [100, 0, 0], [100, 60, 0]]);
    const b = shape([[600, 260, 0], [600, 200, 0], [500, 200, 0]]);
    const m = matchShapes(a, b, { matchCorners: false });
    expect(m.reversed).toBe(true);
    expect(evalMap(m.map, 0)).toBeCloseTo(1);
    const same = matchShapes(a, shape([[500, 200, 0], [600, 200, 0], [600, 260, 0]]), { matchCorners: false });
    expect(same.reversed).toBe(false);
  });

  it('closed strokes: best start offset and direction', () => {
    const a = shape(circle(0, 0, 50, 0, 1), true);
    const b = shape(circle(300, 0, 50, Math.PI / 2, 1), true); // starts a quarter turn later
    const m = matchShapes(a, b, { matchCorners: false });
    expect(m.reversed).toBe(false);
    expect(Math.abs(evalMap(m.map, 0.25))).toBeLessThan(0.03); // A at a quarter = B's start
    const c = shape(circle(0, 0, 50, 0, -1), true);
    expect(matchShapes(a, c, { matchCorners: false }).reversed).toBe(true);
  });

  it('pins corners so they do not slide', () => {
    // an L whose corner moves along the outline (short-long vs long-short legs)
    const a = shape([[0, 0, 0], [30, 0, 0], [30, 90, 0]]);
    const b = shape([[0, 0, 0], [90, 0, 0], [90, 30, 0]]);
    const plain = matchShapes(a, b, { matchCorners: false });
    const pinned = matchShapes(a, b, { matchCorners: true });
    expect(pinned.corners).toBe(1);
    expect(evalMap(pinned.map, 0.25)).toBeCloseTo(0.75, 1);
    expect(Math.abs(evalMap(plain.map, 0.25) - 0.25)).toBeLessThan(1e-9);
  });

  it('maps invert and compose', () => {
    const m = { xs: [0, 0.5, 1], ys: [0, 0.8, 1], closed: false };
    const inv = invertMap(m);
    for (const u of [0, 0.2, 0.5, 0.9]) expect(evalMap(inv, evalMap(m, u))).toBeCloseTo(u);
    const r = { xs: [0, 1], ys: [1, 0], closed: false };
    expect(evalMap(composeMaps(m, r), 0.5)).toBeCloseTo(0.2);
    const c = { xs: [0, 1], ys: [0.3, 1.3], closed: true };
    expect(evalMap(invertMap(c), evalMap(c, 0.9))).toBeCloseTo(0.9);
  });
});
