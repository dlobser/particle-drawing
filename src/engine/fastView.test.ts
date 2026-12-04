import { describe, expect, it } from 'vitest';
import { detailOf, levelOf, MAX_DETAIL_LEVEL, stepDetail, type DetailState } from './fastView';

/** Drive the controller against a cost model for n frames; returns the levels it went through. */
function drive(cost: (lod: number) => number, budget: number, n = 16, start: DetailState = { k: 0 }) {
  let st = start;
  const seen: number[] = [];
  for (let i = 0; i < n; i++) {
    const lod = detailOf(st.k);
    st = stepDetail(st, { ms: cost(lod), lod, t: i * 40 }, budget);
    seen.push(st.k);
  }
  return { st, seen };
}

describe('fast viewport detail levels', () => {
  it('levels are half-stops', () => {
    expect(detailOf(0)).toBe(1);
    expect(detailOf(2)).toBeCloseTo(0.5);
    expect(detailOf(99)).toBeCloseTo(detailOf(MAX_DETAIL_LEVEL));
    expect(levelOf(1)).toBe(0);
    expect(levelOf(0.5)).toBe(2);
    expect(levelOf(0.3)).toBe(4);
  });

  it('a light scene stays at full detail', () => {
    expect(drive(() => 10, 40).seen.every((k) => k === 0)).toBe(true);
    expect(stepDetail({ k: 0 }, { ms: 44, lod: 1 }, 40).k).toBe(0); // inside the tolerance
  });

  it('a heavy scene converges to the most detail that fits and stays there', () => {
    // 8 ms fixed + 400 ms x detail; budget 40 ms => detail must be <= 0.08
    const cost = (lod: number) => 8 + 400 * lod;
    const { st, seen } = drive(cost, 40);
    expect(cost(detailOf(st.k))).toBeLessThanOrEqual(40);
    expect(cost(detailOf(st.k - 1))).toBeGreaterThan(40 * 0.95); // one level more would not fit
    expect(new Set(seen.slice(-6)).size).toBe(1); // no oscillation
    expect(seen.indexOf(st.k)).toBeLessThanOrEqual(4); // gets there in a few frames
  });

  it('stops dropping when the cost is mostly fixed (per stroke), even over budget', () => {
    // 60 ms fixed + 40 ms x detail, budget 40: fewer dots cannot reach the budget
    const cost = (lod: number) => 60 + 40 * lod;
    const { st, seen } = drive(cost, 40);
    expect(detailOf(st.k)).toBeGreaterThanOrEqual(0.3); // dots <= a quarter of the fixed part, not 2 %
    expect(new Set(seen.slice(-6)).size).toBe(1);
  });

  it('comes back up from a level that is lower than needed', () => {
    // 27 ms fixed + 30 ms x detail, budget 41.7: started far too low
    const cost = (lod: number) => 27 + 30 * lod;
    const { st } = drive(cost, 41.7, 16, { k: 8 });
    expect(cost(detailOf(st.k))).toBeLessThanOrEqual(41.7);
    expect(detailOf(st.k)).toBeGreaterThanOrEqual(0.3);
  });

  it('comes back to full detail when the scene gets lighter', () => {
    expect(drive(() => 5, 40, 12, { k: 8 }).st.k).toBe(0);
    expect(drive((lod) => 4 + 6 * lod, 40, 12, { k: 8 }).st.k).toBe(0);
  });

  it('a full-detail frame that fitted restores full detail at once', () => {
    expect(stepDetail({ k: 6 }, { ms: 12, lod: 1 }, 40).k).toBe(0);
  });

  it('a slow full-detail frame seeds the level, and never raises detail', () => {
    expect(stepDetail({ k: 0 }, { ms: 640, lod: 1 }, 40).k).toBe(4); // at most 4 half-stops per sample
    expect(stepDetail({ k: 6 }, { ms: 80, lod: 1 }, 40).k).toBe(6);
  });

  it('forgets an old second sample', () => {
    const st = stepDetail({ k: 4, a: { ms: 500, lod: 1, t: 0 } }, { ms: 30, lod: detailOf(4), t: 20000 }, 40);
    expect(st.b).toBeUndefined();
  });

  it('never goes below the lowest level', () => {
    expect(drive(() => 9999, 40, 20).st.k).toBeLessThanOrEqual(MAX_DETAIL_LEVEL);
  });
});
