import { describe, expect, it } from 'vitest';
import { applyWarpUv, planFeedback, warpUv } from './feedback';

describe('feedback trails', () => {
  it('warp: identity, zoom about the centre, shift', () => {
    const id = warpUv({ zoom: 1, rotate: 0, shift: [0, 0] });
    expect(applyWarpUv(id, 0.3, 0.7)).toEqual([0.3, 0.7]);
    const z = warpUv({ zoom: 2, rotate: 0, shift: [0, 0] });
    const [u, v] = applyWarpUv(z, 1, 1);
    expect(u).toBeCloseTo(0.75); // content grows: the corner reads from halfway in
    expect(v).toBeCloseTo(0.75);
    expect(applyWarpUv(z, 0.5, 0.5)[0]).toBeCloseTo(0.5);
    const s = warpUv({ zoom: 1, rotate: 0, shift: [0.1, 0] });
    expect(applyWarpUv(s, 0.5, 0.5)[0]).toBeCloseTo(0.4);
    const r = warpUv({ zoom: 1, rotate: 90, shift: [0, 0] });
    const q = applyWarpUv(r, 1, 0.5);
    expect(q[0]).toBeCloseTo(0.5);
  });

  it('steps incrementally on playback and restarts with pre-roll on jumps', () => {
    expect(planFeedback(9, 10, 0, 0)).toEqual({ reset: false, frames: [10] });
    expect(planFeedback(10, 10, 0, 0).frames).toEqual([]);
    const jump = planFeedback(3, 8, 5, 2);
    expect(jump.reset).toBe(true);
    expect(jump.frames).toEqual([3, 4, 5, 6, 7, 8]);
    expect(planFeedback(null, 5, 5, 0).frames).toEqual([5]);
  });
});
