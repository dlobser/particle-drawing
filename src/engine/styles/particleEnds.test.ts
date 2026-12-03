import { describe, expect, it } from 'vitest';
import '../../core/properties';
import type { LookStyle, Stroke } from '../../core/types';
import { SAMPLE_FLOATS, S_JITTER, S_POS, S_SCATTER, S_WIDTH } from '../bake/layout';
import { nearestVisible, strokeMods } from '../reveal/math';
import { STROKE_PARAM_FLOATS, packStrokeParams, writeDefaultParams } from '../reveal/params';
import { capKeeps, detectCorners, foldAtCorner, packEnds, planCaps, type Corner } from './particleEnds';

/** Deterministic uniform randoms. */
function rng(seed = 7) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Baked samples (positions only + width/scatter/jitter) along a polyline at even arc spacing h. */
function bakePolyline(pts: [number, number][], h: number, width = 20): { data: Float32Array; count: number; length: number } {
  const seg: number[] = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = seg[seg.length - 1];
  const count = Math.round(L / h) + 1;
  const data = new Float32Array(count * SAMPLE_FLOATS);
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = (i / (count - 1)) * L;
    while (j < pts.length - 2 && seg[j + 1] < s) j++;
    const t = (s - seg[j]) / Math.max(1e-9, seg[j + 1] - seg[j]);
    const o = i * SAMPLE_FLOATS;
    data[o + S_POS] = pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t;
    data[o + S_POS + 1] = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t;
    data[o + S_WIDTH] = width;
    data[o + S_SCATTER] = 0;
    data[o + S_JITTER] = 1;
  }
  return { data, count, length: L };
}

const style = (params: Record<string, unknown> = {}): LookStyle => ({ type: 'particles', ...params });

describe('particle ends: caps', () => {
  it('a dot past the end is kept iff it lies inside the half disc (round), the triangle (tapered), never (flat)', () => {
    const R = 10;
    for (let a = 0; a <= 12; a += 0.5) {
      for (let y = -12; y <= 12; y += 0.5) {
        expect(capKeeps('round', a, y, R)).toBe(a <= 0 || a * a + y * y <= R * R);
        expect(capKeeps('flat', a, y, R)).toBe(a <= 0);
        expect(capKeeps('tapered', a, y, R)).toBe(a <= 0 || a <= 2 * (R - Math.abs(y)));
      }
    }
  });

  it('dot density per unit area in the cap equals the body', () => {
    // straight line along x, 0..L; dots stratified at `sp`, y = v halfW + ns spread (even profile)
    const L = 200, halfW = 10, spread = 5, R = halfW + spread, sp = 0.001;
    const rand = rng(3);
    const nBody = Math.floor(L / sp) + 1;
    const nCap = Math.ceil(R / sp);
    const dots: [number, number][] = [];
    const y = () => (rand() * 2 - 1) * halfW + (rand() * 2 - 1) * spread;
    for (let i = 0; i < nBody; i++) dots.push([Math.min(L, (i + rand()) * sp), y()]);
    for (let j = 0; j < nCap; j++) {
      const a = (j + rand()) * sp;
      const yy = y();
      if (capKeeps('round', a, yy, R)) dots.push([L + a, yy]);
    }
    // same window across the line (|y| < 4) in the body and in the cap (where the disc covers it: a <= sqrt(R^2 - 16))
    const count = (x0: number, x1: number) => dots.filter(([x, yy]) => x >= x0 && x < x1 && Math.abs(yy) < 4).length / (x1 - x0);
    const body = count(50, 150);
    const cap = count(L + 0.5, L + 12);
    expect(Math.abs(cap / body - 1)).toBeLessThan(0.05);
    // nothing outside the disc, and the cap reaches R on the axis
    expect(dots.every(([x, yy]) => x <= L || (x - L) ** 2 + yy ** 2 <= R * R + 1e-9)).toBe(true);
    expect(dots.reduce((m, [x]) => Math.max(m, x), 0)).toBeGreaterThan(L + R * 0.9);
    // the cap's width at distance a follows sqrt(R^2 - a^2)
    for (const a of [3, 8, 12]) {
      const ys = dots.filter(([x]) => Math.abs(x - L - a) < 0.25).map(([, yy]) => Math.abs(yy));
      const top = ys.reduce((m, v) => Math.max(m, v), 0);
      expect(top).toBeLessThanOrEqual(Math.sqrt(R * R - (a - 0.25) ** 2) + 1e-9);
      expect(top).toBeGreaterThan(Math.sqrt(R * R - (a + 0.25) ** 2) - 1.5);
    }
  });

  it('cap counts cover the band radius at each end, none for flat', () => {
    const b = bakePolyline([[0, 0], [100, 0]], 2, 20);
    const item = { bakedData: b.data, sampleCount: b.count, meanWidth: 20 };
    expect(planCaps(item, style({ cap: 'flat' }), 0.5, 100)).toEqual([0, 0]);
    const [n0, n1] = planCaps(item, style({ cap: 'round', scatter: 5 }), 0.5, 100);
    expect(n0 * 0.5).toBeGreaterThanOrEqual(15); // R = 10 + 5 (jitter 1, grain amount 1)
    expect(n1).toBe(n0);
    const [t0] = planCaps(item, style({ cap: 'tapered', scatter: 5 }), 0.5, 100);
    expect(t0 * 0.5).toBeGreaterThanOrEqual(30);
  });

  it('packs the ends bits (flat ends and sharp corners are the default)', () => {
    expect(packEnds(style())).toBe(0);
    expect(packEnds(style({ cap: 'round', join: 'round', dashCap: 'round' }))).toBe(1 | 4 | 8);
    expect(packEnds(style({ cap: 'flat', join: 'sharp', dashCap: 'flat' }))).toBe(0);
    expect(packEnds(style({ cap: 'tapered' })) & 3).toBe(2);
  });
});

describe('particle ends: round ends of the visible part', () => {
  function params(extra: Record<string, unknown>, length = 100) {
    const p = new Float32Array(2 * STROKE_PARAM_FLOATS);
    writeDefaultParams(p, 0);
    packStrokeParams(p, 1, { id: 'k', kind: 'ink', surface: '', look: '', color: [0, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {}, ...extra } as Stroke, length, 0);
    return p;
  }

  it('a hidden dot just past the draw-on head finds the head', () => {
    const p = params({ reveal: { mode: 'whole', head: 0.5, tailFade: 0 } });
    const v = nearestVisible(p, 1, 0.53, 100, 5, true);
    expect(v).toBeCloseTo(0.5, 3);
    expect(strokeMods(p, 1, v).alpha).toBeGreaterThan(0);
    expect(nearestVisible(p, 1, 0.6, 100, 5, true)).toBe(-1); // 10 units away, reach 5
  });

  it('segment mode has a round tail too; reverse direction maps the head back to u', () => {
    const p = params({ reveal: { mode: 'segment', head: 0.6, segLength: 0.2, tailFade: 0 } });
    expect(nearestVisible(p, 1, 0.38, 100, 5, true)).toBeCloseTo(0.4, 3);
    const r = params({ reveal: { mode: 'whole', head: 0.3, direction: 'reverse', tailFade: 0 } });
    expect(nearestVisible(r, 1, 0.68, 100, 5, true)).toBeCloseTo(0.7, 3);
  });

  it('dash ends: the gap side of a dash end finds it; flat dash ends do not', () => {
    const p = params({ dash: { enabled: true, length: 40, gap: 20, offset: 0 } }, 600);
    // dash 0..40 units, gap 40..60: a dot at 43 units is 3 past the end
    const v = nearestVisible(p, 1, 43 / 600, 600, 5, true);
    expect(v * 600).toBeCloseTo(40, 1);
    const w = nearestVisible(p, 1, 57 / 600, 600, 5, true);
    expect(w * 600).toBeCloseTo(60, 1);
    expect(nearestVisible(p, 1, 43 / 600, 600, 5, false)).toBe(-1);
  });
});

describe('particle ends: corners', () => {
  const L90: [number, number][] = [[0, 0], [100, 0], [100, 100]];

  it('finds the corner of an L at its point, and the same one at live and committed spacing', () => {
    for (const h of [0.37, 2]) {
      const b = bakePolyline(L90, h);
      const cs = detectCorners(b.data, b.count, b.length, 5);
      expect(cs.length).toBe(1);
      expect(cs[0].c[0]).toBeCloseTo(100, 0);
      expect(cs[0].c[1]).toBeCloseTo(0, 0);
      expect(Math.abs(cs[0].s - 100)).toBeLessThan(0.5);
      expect((cs[0].angle * 180) / Math.PI).toBeCloseTo(90, 0);
    }
  });

  it('leaves smooth curves alone', () => {
    const arc: [number, number][] = [];
    for (let i = 0; i <= 200; i++) arc.push([60 * Math.cos(i * 0.02), 60 * Math.sin(i * 0.02)]);
    const b = bakePolyline(arc, 2);
    expect(detectCorners(b.data, b.count, b.length, 5)).toEqual([]);
    const straight = bakePolyline([[0, 0], [300, 0]], 2);
    expect(detectCorners(straight.data, straight.count, straight.length, 5)).toEqual([]);
  });

  it('a 90 degree corner: the outer wedge is filled at body density, the inside is not doubled', () => {
    const R = 10, sp = 0.004;
    const k: Corner = { s: 100, c: [100, 0, 0], tA: [1, 0, 0], tB: [0, 1, 0], window: 6, angle: Math.PI / 2 };
    const rand = rng(11);
    const out: [number, number][] = [];
    for (let i = 0; (i + 1) * sp <= 200; i++) {
      const s = (i + rand()) * sp;
      const y = (rand() * 2 - 1) * R;
      // the line: along x to the corner, then up; side = right of travel
      const pos: [number, number, number] = s < 100 ? [s, 0, 0] : [100, s - 100, 0];
      const side: [number, number, number] = s < 100 ? [0, -1, 0] : [1, 0, 0];
      const p = foldAtCorner(k, s - 100, pos, side, y, R);
      if (p) out.push([p[0], p[1]]);
    }
    const perArea = (pred: (x: number, y: number) => boolean, area: number) => out.filter(([x, y]) => pred(x, y)).length / area;
    // body density (dots per unit area): a stretch of the first piece away from the corner
    const body = perArea((x, y) => x > 20 && x < 70 && Math.abs(y) < R, 50 * 2 * R);
    // outer wedge (the turn is to the left, so outside is x > 100, y < 0): quarter disc of radius 0.95 R
    const r0 = 0.95 * R;
    const wedge = perArea((x, y) => x > 100 && y < 0 && (x - 100) ** 2 + y * y < r0 * r0, (Math.PI * r0 * r0) / 4);
    expect(Math.abs(wedge / body - 1)).toBeLessThan(0.1);
    // nothing beyond R in the outer quadrant
    expect(out.filter(([x, y]) => x > 100 && y < 0 && (x - 100) ** 2 + y * y > R * R * 1.0001).length).toBe(0);
    // inside corner square (x 90..100, y 0..10): each point once
    const inner = perArea((x, y) => x > 90 && x < 100 && y > 0 && y < 10, 100);
    expect(Math.abs(inner / body - 1)).toBeLessThan(0.1);
    // sharp joins (no fold) leave the wedge empty and double the inside
    const sharp: [number, number][] = [];
    const rand2 = rng(11);
    for (let i = 0; (i + 1) * sp <= 200; i++) {
      const s = (i + rand2()) * sp;
      const y = (rand2() * 2 - 1) * R;
      sharp.push(s < 100 ? [s, -y] : [100 + y, s - 100]);
    }
    expect(sharp.filter(([x, y]) => x > 100 && y < 0).length).toBe(0);
    const sharpInner = sharp.filter(([x, y]) => x > 90 && x < 100 && y > 0 && y < 10).length / 100;
    expect(sharpInner / body).toBeGreaterThan(1.8);
  });

  it('keeps every body dot at its arc length (u unchanged): folding moves position only', () => {
    const k: Corner = { s: 100, c: [100, 0, 0], tA: [1, 0, 0], tB: [0, 1, 0], window: 6, angle: Math.PI / 2 };
    // far from the corner the dot is exactly where the line puts it
    expect(foldAtCorner(k, -50, [50, 0, 0], [0, -1, 0], 3, 10)).toEqual([50, -3, 0]);
    expect(foldAtCorner(k, 50, [100, 50, 0], [1, 0, 0], -2, 10)).toEqual([98, 50, 0]);
  });
});
