import { describe, expect, it } from 'vitest';
import { stepFrame, stepFrames } from './playbackMath';

const R = { lo: 2, hi: 5 };

describe('playback stepping', () => {
  it('loops forward and backward', () => {
    expect(stepFrame(5, 1, R, 'loop')).toMatchObject({ frame: 2, wrapped: true });
    expect(stepFrame(2, -1, R, 'loop')).toMatchObject({ frame: 5, wrapped: true });
    expect(stepFrame(3, 1, R, 'loop')).toMatchObject({ frame: 4, wrapped: false });
  });
  it('ping-pongs', () => {
    expect(stepFrame(5, 1, R, 'pingpong')).toMatchObject({ frame: 4, direction: -1 });
    expect(stepFrames(4, 1, R, 'pingpong', 4)).toMatchObject({ frame: 2, direction: -1 });
  });
  it('stops at the end in once mode and jumps into the range', () => {
    expect(stepFrame(5, 1, R, 'once')).toMatchObject({ frame: 5, stopped: true });
    expect(stepFrame(9, 1, R, 'loop')).toMatchObject({ frame: 2 });
  });
});
