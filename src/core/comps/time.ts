/**
 * Clip time (pure): parent time -> inner comp time. Times are frames, fractional allowed.
 *
 *   local = t - clip.start                                    (0 <= local < length while active)
 *   freeze  -> freezeFrame
 *   remap   -> remapTime  (a keyable property: pass the evaluated clip, keys are in parent frames)
 *   else    -> forward: srcIn + local x s
 *              reverse: srcIn + (length - 1 - local) x s     (s = |speed|; mirror of forward on whole frames)
 *   then the loop mode wraps it into the inner comp's frames [0, frames):
 *     none: unchanged (the inner comp shows what it shows there), hold: clamp to [0, frames - 1],
 *     loop: modulo frames, pingpong: triangle wave over [0, frames - 1].
 * Reverse = `speed < 0` XOR `reverse === true`. Speed 0 holds srcIn.
 */
import type { Clip, ClipLoop, Layer } from '../types';
import { clipEnd, layerClips } from './model';

/** Is the clip shown at parent time t (start <= t < start + length, not hidden)? */
export function clipActiveAt(clip: Clip, t: number): boolean {
  return clip.visible !== false && t >= clip.start - 1e-9 && t < clipEnd(clip) - 1e-9;
}

/** The clip shown on a layer at parent time t (comp layers hold non-overlapping clips). */
export function clipAt(layer: Layer, t: number): Clip | undefined {
  return layerClips(layer).find((c) => clipActiveAt(c, t));
}

export function clipReversed(clip: Pick<Clip, 'speed' | 'reverse'>): boolean {
  return (clip.speed < 0) !== (clip.reverse === true);
}

/** Inner frames covered by the clip without loop/remap/freeze: [srcIn, srcIn + length x |speed|). */
export function clipSourceSpan(clip: Clip): number {
  return clip.length * Math.abs(clip.speed);
}

/** Inner time before the loop mode (linear mapping only: no freeze, no remap). */
export function clipLinearTime(clip: Pick<Clip, 'start' | 'length' | 'srcIn' | 'speed' | 'reverse'>, t: number): number {
  const local = t - clip.start;
  const s = Math.abs(clip.speed);
  return clipReversed(clip) ? clip.srcIn + (clip.length - 1 - local) * s : clip.srcIn + local * s;
}

/** Wrap an inner time into [0, frames) by a loop mode. */
export function wrapInnerTime(x: number, frames: number, loop: ClipLoop | undefined): number {
  const n = Math.max(1, frames);
  switch (loop) {
    case 'hold':
      return Math.min(n - 1, Math.max(0, x));
    case 'loop':
      return ((x % n) + n) % n;
    case 'pingpong': {
      const half = n - 1;
      if (half <= 0) return 0;
      const k = ((x % (2 * half)) + 2 * half) % (2 * half);
      return k <= half ? k : 2 * half - k;
    }
    default:
      return x;
  }
}

/**
 * Inner comp time of a clip at parent time t. `clip` should be the evaluated clip (keyed `remapTime`,
 * `freezeFrame`... applied: engine evaluateScene). `innerFrames` = the inner comp's `settings.frames`.
 */
export function clipInnerTime(clip: Clip, t: number, innerFrames: number): number {
  let x: number;
  if (clip.freeze === true) x = Number(clip.freezeFrame ?? 0);
  else if (clip.remap === true) x = Number(clip.remapTime ?? clip.srcIn);
  else x = clipLinearTime(clip, t);
  if (!Number.isFinite(x)) x = 0;
  return wrapInnerTime(x, innerFrames, clip.loop);
}
