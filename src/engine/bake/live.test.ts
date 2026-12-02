import { describe, expect, it } from 'vitest';
import { LiveStrokeBuilder } from './live';
import { SAMPLE_FLOATS, S_ARC, S_SIDE, S_TAN } from './layout';

/** A wobbly pen path with uneven event spacing (like a real tablet). */
function penPath(n: number): [number, number, number][] {
  const pts: [number, number, number][] = [];
  let x = 0;
  for (let i = 0; i < n; i++) {
    x += 0.3 + ((i * 7919) % 13) / 10; // 0.3 .. 1.5 units per event
    pts.push([x, 20 * Math.sin(x / 15) + (((i * 104729) % 7) - 3) * 0.05, 0]);
  }
  return pts;
}

describe('live stroke builder (append-only)', () => {
  it('never changes samples before the reported tail, and positions never change at all', () => {
    const b = new LiveStrokeBuilder([0, 0, 0, 1], 0.5);
    const path = penPath(400);
    let prev = new Float32Array(0);
    let prevCount = 0;
    for (const p of path) {
      const from = b.push(p, { width: 4 + p[1] * 0.01 });
      // everything before `from` is byte-identical to the previous state
      let bad = 0;
      for (let i = 0; i < Math.min(from, prevCount) * SAMPLE_FLOATS; i++) if (b.data[i] !== prev[i]) bad++;
      // positions and channels of every earlier sample are fixed (only frames of the last k may refine)
      for (let i = 0; i < prevCount; i++) {
        const o = i * SAMPLE_FLOATS;
        for (let f = 0; f < 3; f++) if (b.data[o + f] !== prev[o + f]) bad++;
        if (b.data[o + S_ARC] !== prev[o + S_ARC]) bad++;
      }
      expect(bad).toBe(0);
      expect(from).toBeGreaterThanOrEqual(Math.max(0, prevCount - b.k));
      prev = b.data.slice(0, b.count * SAMPLE_FLOATS);
      prevCount = b.count;
    }
  });

  it('samples sit exactly at i x spacing, so s -> sample index is exact (no breathing)', () => {
    const b = new LiveStrokeBuilder([0, 0, 0, 1], 0.5);
    for (const p of penPath(200)) b.push(p, {});
    expect(b.length).toBeCloseTo((b.count - 1) * 0.5, 6);
    for (let i = 0; i < b.count; i++) expect(b.data[i * SAMPLE_FLOATS + S_ARC]).toBeCloseTo(i * 0.5, 3);
  });

  it('has no tip with a degenerate tangent: every frame is a unit side vector', () => {
    const b = new LiveStrokeBuilder([0, 0, 0, 1], 1);
    b.push([0, 0, 0], {});
    b.push([1.00001, 0, 0], {}); // a step just past one spacing, then tiny jitters
    b.push([1.00002, 0.00001, 0], {});
    b.push([1.00001, -0.00001, 0], {});
    for (let i = 0; i < b.count; i++) {
      const o = i * SAMPLE_FLOATS;
      expect(Math.hypot(b.data[o + S_SIDE], b.data[o + S_SIDE + 1])).toBeCloseTo(1, 5);
      expect(b.data[o + S_TAN]).toBeGreaterThan(0.99);
    }
  });

  it('clamps the spacing to a sane range', () => {
    expect(new LiveStrokeBuilder([0, 0, 0, 1], 1e-9).spacing).toBeGreaterThan(0.1);
    expect(new LiveStrokeBuilder([0, 0, 0, 1], 100).spacing).toBe(2);
  });
});
