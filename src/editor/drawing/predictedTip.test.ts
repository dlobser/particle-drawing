import { describe, expect, it } from 'vitest';
import { clampPrediction } from './predictedTip';

describe('predicted tip clamp', () => {
  it('keeps a prediction along the direction of travel, clamped in length', () => {
    expect(clampPrediction([10, 0], [0, 0], [15, 1], 40)).toEqual([15, 1]);
    const far = clampPrediction([10, 0], [0, 0], [110, 0], 20)!;
    expect(far[0]).toBeCloseTo(30);
    expect(far[1]).toBeCloseTo(0);
  });
  it('drops predictions that turn away, and when the pen barely moves', () => {
    expect(clampPrediction([10, 0], [0, 0], [10, 8], 40)).toBeNull(); // 90 degrees
    expect(clampPrediction([10, 0], [0, 0], [2, 0], 40)).toBeNull(); // backwards
    expect(clampPrediction([10, 0], [9.9, 0], [20, 0], 40)).toBeNull(); // no motion
    expect(clampPrediction([10, 0], null, [20, 0], 40)).toBeNull();
  });
});
