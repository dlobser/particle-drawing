import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { PLOOK_WORDS, f16Bits, flagsWithRefWidth, liveDotSpacingFor, packParticleLook, planDots, referenceWidth, squareToDisc, tubeUnit } from './particlePlan';
import { PARTICLE_PARAMS_WGSL } from './particleShader';
import { SAMPLE_FLOATS, S_WIDTH } from '../bake/layout';
import '../../core/properties/particleStyle.props';

describe('brush stroke dot spacing (live = committed)', () => {
  const style = { type: 'particles', density: 0.5, maxDots: 1000000 };
  const look = { styles: [style] };
  const item = { strokeId: 'k', seed: 1, layerIndex: 0, sampleOffset: 0, sampleCount: 10, length: 200, meanWidth: 7, meanDensity: 0.8, style, lookId: 'l', model: mat4.create() };

  it('a surface whose units differ from brush units gets the same number of dots (spacing x k squared)', () => {
    // brush width 10 over a 200-unit gesture on the home plane
    const home = planDots({ ...item, length: 200, liveDotSpacing: liveDotSpacingFor(look, 10) }, style);
    for (const k of [0.25, 0.5, 2]) {
      // the same gesture on a surface with k surface units per brush unit: length and width both scale by k
      const sp = liveDotSpacingFor(look, 10 * k) * k * k;
      const on = planDots({ ...item, length: 200 * k, liveDotSpacing: sp }, style);
      expect(Math.abs(on.count - home.count)).toBeLessThanOrEqual(1);
    }
  });

  it('spacing = 1 / (density x reference width), independent of the mean width', () => {
    const sp = liveDotSpacingFor(look, 10);
    expect(sp).toBeCloseTo(0.2);
    const live = planDots({ ...item, liveDotSpacing: sp, meanWidth: 10, meanDensity: 1 }, style);
    const committed = planDots({ ...item, liveDotSpacing: sp }, style);
    expect(committed).toEqual(live);
    expect(committed.count).toBe(1001);
  });

  it('level of detail widens the spacing over the same length', () => {
    const p = planDots({ ...item, liveDotSpacing: 0.2, lodScale: 0.5 }, style);
    expect(p.spacing).toBeCloseTo(0.4);
    expect(p.count).toBe(501);
  });

  it('falls back to density 1 without a particle style', () => {
    expect(liveDotSpacingFor({ styles: [{ type: 'line' }] }, 4)).toBeCloseTo(0.25);
  });
});

describe('dot counts stay finite (smear regression)', () => {
  const style = { type: 'particles', density: 0.5, maxDots: 1000000 };
  const item = { strokeId: 'k', seed: 1, layerIndex: 0, sampleOffset: 0, sampleCount: 10, length: 200, meanWidth: 7, meanDensity: 0.8, style, lookId: 'l', model: mat4.create() };

  it('a smear stroke (no dotWidth: Number(undefined) is NaN) plans by density x length x width', () => {
    const dotWidth = Number(undefined);
    const spacing = dotWidth > 0 ? liveDotSpacingFor({ styles: [style] }, dotWidth) : undefined;
    expect(spacing).toBeUndefined();
    const p = planDots({ ...item, liveDotSpacing: spacing }, style);
    expect(p.count).toBe(Math.round(0.5 * 200 * 7 * 0.8));
  });

  it('a smeared brush stroke keeps its dots (fixed spacing over the displaced length)', () => {
    const p = planDots({ ...item, length: 260, liveDotSpacing: liveDotSpacingFor({ styles: [style] }, 10) }, style);
    expect(p.count).toBe(Math.floor(260 / 0.2) + 1);
  });

  it('non-finite bake statistics never produce a NaN count', () => {
    for (const bad of [NaN, Infinity]) {
      for (const p of [planDots({ ...item, length: bad }, style), planDots({ ...item, meanWidth: bad }, style), planDots({ ...item, length: bad, liveDotSpacing: 0.2 }, style)]) {
        expect(Number.isFinite(p.count)).toBe(true);
        expect(Number.isFinite(p.spacing)).toBe(true);
      }
    }
  });
});

describe('tube depth (cross-section around the line)', () => {
  /** Inverse CDF of a profile density p(x) over x in [-1, 1] (what the LUT atlas stores), sampled at u. */
  const inverseCdf = (p: (x: number) => number) => {
    const N = 4096;
    const cdf = [0];
    for (let i = 0; i < N; i++) cdf.push(cdf[i] + p(-1 + (2 * (i + 0.5)) / N));
    const tot = cdf[N];
    return (u: number) => {
      const t = u * tot;
      let lo = 0, hi = N;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (cdf[m] <= t) lo = m; else hi = m;
      }
      return -1 + (2 * (lo + (t - cdf[lo]) / Math.max(1e-12, cdf[lo + 1] - cdf[lo]))) / N;
    };
  };
  // deterministic low-discrepancy pairs
  const pts = (inv: (u: number) => number, n = 20000) =>
    Array.from({ length: n }, (_, i) => tubeUnit(inv((i + 0.5) / n), ((i * 0.7548776662) % 1 + 1) % 1));
  /** Fraction of points within radius r. */
  const within = (ps: [number, number][], r: number) => ps.filter(([a, b]) => Math.hypot(a, b) <= r).length / ps.length;

  it('stays inside the unit disc and is deterministic', () => {
    for (const [a, b] of pts(inverseCdf(() => 1), 2000)) expect(Math.hypot(a, b)).toBeLessThanOrEqual(1 + 1e-9);
    expect(tubeUnit(0.3, 0.2)).toEqual(tubeUnit(0.3, 0.2));
  });

  it('a flat profile fills the disc evenly (fraction within r = r squared)', () => {
    const ps = pts(inverseCdf(() => 1));
    for (const r of [0.25, 0.5, 0.75]) expect(within(ps, r)).toBeCloseTo(r * r, 2);
    // and evenly over the angle: as many dots above the surface as below, left as right
    expect(ps.filter(([, b]) => b > 0).length / ps.length).toBeCloseTo(0.5, 2);
    expect(ps.filter(([a]) => a > 0).length / ps.length).toBeCloseTo(0.5, 2);
  });

  it('an edge-heavy profile makes a hollow tube, a centre-heavy one a dense core', () => {
    const hollow = pts(inverseCdf((x) => Math.abs(x) ** 8));
    expect(within(hollow, 0.8)).toBeLessThan(0.1);
    const core = pts(inverseCdf((x) => Math.max(0, 1 - Math.abs(x)) ** 4));
    // P(|v| < 0.25) = 1 - 0.75^5 = 0.76, against 0.25 for the even disc
    expect(within(core, 0.5)).toBeGreaterThan(0.7);
  });

  it('a one-sided profile keeps its dots on that side (flip mirrors it)', () => {
    const right = pts(inverseCdf((x) => (x > 0 ? 1 : 0.05)));
    expect(right.filter(([a]) => a > 0).length / right.length).toBeGreaterThan(0.9);
  });

  it('square to disc maps the square onto the disc continuously', () => {
    expect(Math.hypot(...squareToDisc(1, 1))).toBeCloseTo(1);
    expect(Math.hypot(...squareToDisc(1, 0.3))).toBeCloseTo(1);
    expect(squareToDisc(0.5, 0)).toEqual([0.5, 0]);
    expect(squareToDisc(0, 0)).toEqual([0, 0]);
    const a = squareToDisc(0.7, 0.7), b = squareToDisc(0.7, 0.7001);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-3);
  });

  it('half floats round-trip the reference width', () => {
    const half = (h: number) => {
      const e = (h >> 10) & 31, m = h & 1023;
      return e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15);
    };
    for (const w of [0.01, 1, 2, 7.3, 40, 123.4, 5000]) expect(half(f16Bits(w)) / w).toBeCloseTo(1, 2);
    expect(f16Bits(0)).toBe(0);
    expect(f16Bits(NaN)).toBe(0);
    expect(f16Bits(1)).toBe(0x3c00);
    expect(flagsWithRefWidth(1, 1)).toBe((0x3c00 << 16) | 1);
  });

  it('reference width is the widest baked width', () => {
    const data = new Float32Array(SAMPLE_FLOATS * 3);
    [4, 9, 6].forEach((w, i) => (data[i * SAMPLE_FLOATS + S_WIDTH] = w));
    expect(referenceWidth({ bakedData: data, sampleCount: 3, meanWidth: 6, bakeVersion: 1, sampleOffset: 0 })).toBe(9);
    expect(referenceWidth({ sampleCount: 0, meanWidth: 6, sampleOffset: 0 })).toBe(6);
  });
});

describe('PLook packing', () => {
  it('PLOOK_WORDS matches the WGSL struct (32-bit scalars + two vec4f)', () => {
    const body = PARTICLE_PARAMS_WGSL.slice(PARTICLE_PARAMS_WGSL.indexOf('struct PLook {'), PARTICLE_PARAMS_WGSL.indexOf('};'));
    const fields = body.replace(/\/\*\*[\s\S]*?\*\//g, '').match(/\w+:\s*(f32|u32|vec4f)/g) ?? [];
    const words = fields.reduce((n, f) => n + (f.endsWith('vec4f') ? 4 : 1), 0);
    expect(words).toBe(PLOOK_WORDS);
    // depthShape sits in word 39, just before the vec4s
    const names = fields.map((f) => f.split(':')[0]);
    expect(names.indexOf('depthShape')).toBe(39);
  });

  it('depth shape packs tube = 0 (default, also for old documents) and sheet = 1', () => {
    const f32 = new Float32Array(PLOOK_WORDS);
    const u32 = new Uint32Array(f32.buffer);
    packParticleLook(f32, u32, 0, { type: 'particles', thickness: 10 }, 0, 0, 0);
    expect(u32[39]).toBe(0);
    expect(f32[9]).toBe(10);
    packParticleLook(f32, u32, 0, { type: 'particles', depthShape: 'sheet' }, 0, 0, 0);
    expect(u32[39]).toBe(1);
  });
});
