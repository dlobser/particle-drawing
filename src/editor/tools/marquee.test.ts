import { describe, expect, it } from 'vitest';
import { combineSelection, normRect, outlineHitsRect, segmentHitsRect } from './marquee';

describe('marquee', () => {
  const r = normRect(10, 10, 0, 0);
  it('hits by vertex or crossing segment', () => {
    expect(segmentHitsRect(r, 5, 5, 50, 50)).toBe(true);
    expect(segmentHitsRect(r, -5, 5, 15, 5)).toBe(true); // passes straight through, no vertex inside
    expect(segmentHitsRect(r, -5, 20, 20, 20)).toBe(false);
    expect(segmentHitsRect(r, 20, -5, 30, 30)).toBe(false);
    expect(outlineHitsRect([-10, 5, 0, 30, 5, 0], r)).toBe(true);
    expect(outlineHitsRect([20, 20, 0, 30, 30, 0], r)).toBe(false);
  });
  it('combines with Shift / Ctrl', () => {
    expect(combineSelection(['a', 'b'], ['c'], 'replace')).toEqual(['c']);
    expect(combineSelection(['a', 'b'], ['b', 'c'], 'add')).toEqual(['a', 'b', 'c']);
    expect(combineSelection(['a', 'b'], ['b'], 'remove')).toEqual(['a']);
  });
});
