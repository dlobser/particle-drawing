import { describe, expect, it } from 'vitest';
import { createBrush, type PenSample } from '../../core';
import { pendingFits, submitFit } from './fitClient';
import { runFitJob } from './fitJob';

const samples: PenSample[] = Array.from({ length: 120 }, (_, i) => ({
  x: i * 5, y: 40 * Math.sin(i / 10), z: 0, pressure: 0.3 + 0.5 * Math.sin(i / 30), tiltX: 0, tiltY: 0, twist: 0, t: i * 8,
}));

describe('pen-up fit client', () => {
  it('falls back to a synchronous fit without Worker and matches the direct job', () => {
    const job = { samples, brush: createBrush(), seed: 7, tolerance: 0.5, cornerAngle: 60 };
    let got: ReturnType<typeof runFitJob> | null = null;
    submitFit(job, (r) => (got = r));
    expect(got).not.toBeNull();
    expect(pendingFits()).toBe(0);
    const direct = runFitJob({ ...job, id: 0 });
    expect(got!.points).toEqual(direct.points);
    expect(got!.channels).toEqual(direct.channels);
    expect(got!.points.length % 9).toBe(0);
  });
});
