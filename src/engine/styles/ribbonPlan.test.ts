import { describe, expect, it } from 'vitest';
import { pathFromPolyline } from '../../curves/bezier';
import { SAMPLE_FLOATS, S_POS, S_WIDTH } from '../bake/layout';
import { anchorFractions, buildStations, liveStations, pointIndexU, revealRange, widthRelativeU } from './ribbonPlan';
import { ribbonModifierApply } from './ribbonShader';

function straightSamples(n: number, length: number, width = 10): Float32Array {
  const d = new Float32Array(n * SAMPLE_FLOATS);
  for (let i = 0; i < n; i++) {
    d[i * SAMPLE_FLOATS + S_POS] = (length * i) / (n - 1);
    d[i * SAMPLE_FLOATS + S_WIDTH] = width;
  }
  return d;
}

function circleSamples(n: number, r: number): Float32Array {
  const d = new Float32Array(n * SAMPLE_FLOATS);
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * i) / (n - 1);
    d[i * SAMPLE_FLOATS + S_POS] = Math.cos(a) * r;
    d[i * SAMPLE_FLOATS + S_POS + 1] = Math.sin(a) * r;
    d[i * SAMPLE_FLOATS + S_WIDTH] = 4;
  }
  return d;
}

const tess = (o: Partial<Parameters<typeof buildStations>[0]['tess']>) => ({ mode: 'adaptive' as const, perSpan: 4, tolerancePx: 0.5, spacing: 5, detail: 1, ...o });

describe('ribbon tessellation', () => {
  it('anchor fractions run 0..1 through every curve point', () => {
    const c = pathFromPolyline([[0, 0, 0], [100, 0, 0], [100, 300, 0]]);
    const a = anchorFractions({ closed: false, points: c.points });
    expect(a.length).toBe(3);
    expect(a[0]).toBe(0);
    expect(a[1]).toBeCloseTo(0.25, 2);
    expect(a[2]).toBe(1);
  });

  it('perSpan: n extra pieces per span, 0 = straight lines between points', () => {
    const anchors = [0, 0.25, 1];
    const s0 = buildStations({ length: 400, count: 0, anchors, tess: tess({ mode: 'perSpan', perSpan: 0 }), unitsPerPx: 1 });
    expect(s0).toEqual([0, 100, 400]);
    const s3 = buildStations({ length: 400, count: 0, anchors, tess: tess({ mode: 'perSpan', perSpan: 3 }), unitsPerPx: 1 });
    expect(s3.length).toBe(9);
    expect(s3[1]).toBeCloseTo(25);
  });

  it('spacing follows the global detail multiplier', () => {
    const a = buildStations({ length: 100, count: 0, tess: tess({ mode: 'spacing', spacing: 10 }), unitsPerPx: 1 });
    const b = buildStations({ length: 100, count: 0, tess: tess({ mode: 'spacing', spacing: 10, detail: 2 }), unitsPerPx: 1 });
    expect(a.length).toBe(11);
    expect(b.length).toBe(21);
  });

  it('adaptive: few pieces on straights, more on curves and with tighter tolerance', () => {
    const straight = buildStations({ length: 200, data: straightSamples(101, 200), count: 101, tess: tess({}), unitsPerPx: 1 });
    expect(straight.length).toBeLessThanOrEqual(4);
    const loose = buildStations({ length: Math.PI * 100, data: circleSamples(160, 100), count: 160, tess: tess({ tolerancePx: 4 }), unitsPerPx: 1 });
    const tight = buildStations({ length: Math.PI * 100, data: circleSamples(160, 100), count: 160, tess: tess({ tolerancePx: 0.25 }), unitsPerPx: 1 });
    expect(tight.length).toBeGreaterThan(loose.length);
    // sagitta of each chord stays within the tolerance: chord <= sqrt(8 r tol)
    for (let i = 1; i < tight.length; i++) expect(tight[i] - tight[i - 1]).toBeLessThanOrEqual(Math.sqrt(8 * 100 * 0.25) * 1.3);
  });

  it('clips to the draw-on range with exact end stations', () => {
    const s = buildStations({ length: 100, count: 0, tess: tess({ mode: 'spacing', spacing: 10 }), unitsPerPx: 1, range: [12.5, 61.25] });
    expect(s[0]).toBe(12.5);
    expect(s[s.length - 1]).toBe(61.25);
    expect(s.every((x, i) => i === 0 || x > s[i - 1])).toBe(true);
  });

  it('reveal range: forward / reverse whole and segment modes', () => {
    expect(revealRange(undefined, 100)).toEqual([0, 100]);
    expect(revealRange({ head: 0.4, mode: 'whole' }, 100)).toEqual([0, 40]);
    const seg = revealRange({ head: 0.6, mode: 'segment', segLength: 0.25 }, 100);
    expect(seg[0]).toBeCloseTo(35);
    expect(seg[1]).toBeCloseTo(60);
    expect(revealRange({ head: 0.4, mode: 'whole', direction: 'reverse' }, 100)).toEqual([60, 100]);
    expect(revealRange({ head: 0 }, 100)).toEqual([0, 0]);
  });

  it('texture U: width-relative integral and point index', () => {
    const u = widthRelativeU(straightSamples(11, 100, 10), 11, 100, [0, 50, 100]);
    expect(u[1]).toBeCloseTo(5);
    expect(u[2]).toBeCloseTo(10);
    const p = pointIndexU([0, 0.25, 1], 400, [0, 50, 100, 250, 400]);
    expect(p[1]).toBeCloseTo(0.5);
    expect(p[2]).toBeCloseTo(1);
    expect(p[3]).toBeCloseTo(1.5);
    expect(p[4]).toBeCloseTo(2);
  });
});

describe('live ribbon stations', () => {
  it('stay on the sample grid as the live stroke grows (earlier stations never move)', () => {
    const a = liveStations(10, 11, 2); // ds = 1
    expect(a).toEqual([0, 2, 4, 6, 8, 10]);
    const b = liveStations(13, 14, 2);
    expect(b.slice(0, a.length - 1)).toEqual(a.slice(0, -1));
    expect(b[b.length - 1]).toBe(13);
    expect(liveStations(0, 1, 2)).toEqual([0, 0]);
  });
  it('ribbons take every per-dot modifier except depth of field', () => {
    const apply = ['p = pdForces(p, ctx);', '  p = pdDof(p, ctx);', '  p = pdSmear(p, ctx);'].join('\n');
    const out = ribbonModifierApply(apply);
    expect(out).toContain('pdForces');
    expect(out).toContain('pdSmear');
    expect(out).not.toContain('pdDof');
  });
});
