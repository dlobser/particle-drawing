/** Pure playback stepping: loop, ping-pong and once over a frame range, forward or backward. */
import type { LoopMode } from './framesState';

export interface PlayRange {
  lo: number;
  /** Inclusive. */
  hi: number;
}

export interface PlayStep {
  frame: number;
  direction: 1 | -1;
  /** Playback reached the end in "once" mode. */
  stopped: boolean;
  /** Wrapped around (loop) or bounced (ping-pong): audio must restart. */
  wrapped: boolean;
}

/** Advance one frame. */
export function stepFrame(frame: number, direction: 1 | -1, range: PlayRange, mode: LoopMode): PlayStep {
  const { lo, hi } = range;
  if (hi <= lo) return { frame: lo, direction, stopped: mode === 'once', wrapped: false };
  // outside the range: jump in
  if (frame < lo || frame > hi) return { frame: direction > 0 ? lo : hi, direction, stopped: false, wrapped: true };
  const next = frame + direction;
  if (next >= lo && next <= hi) return { frame: next, direction, stopped: false, wrapped: false };
  if (mode === 'once') return { frame, direction, stopped: true, wrapped: false };
  if (mode === 'loop') return { frame: direction > 0 ? lo : hi, direction, stopped: false, wrapped: true };
  const d = (-direction) as 1 | -1;
  return { frame: frame + d, direction: d, stopped: false, wrapped: true };
}

/** Advance n frames (real-time mode may skip several per display refresh). */
export function stepFrames(frame: number, direction: 1 | -1, range: PlayRange, mode: LoopMode, n: number): PlayStep {
  let s: PlayStep = { frame, direction, stopped: false, wrapped: false };
  let wrapped = false;
  for (let i = 0; i < n; i++) {
    s = stepFrame(s.frame, s.direction, range, mode);
    wrapped ||= s.wrapped;
    if (s.stopped) break;
  }
  return { ...s, wrapped };
}
