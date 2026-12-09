/**
 * Stroke sound playback: the messages between the main thread (player.ts) and the AudioWorklet
 * (strokeSound.worklet.ts), and the pure scheduling maths (which frames to post, when; clock
 * mapping), kept here so they are testable without a browser.
 *
 * Clocks: the worklet's SoundEngine runs on timeline seconds. A `seek` says "timeline second `time`
 * is at AudioContext time `ctxTime`"; the worklet applies it at the start of its next block, moving
 * the engine to time + (currentTime - ctxTime), so the message's own latency does not shift sound
 * against the clips (which start at ctx.currentTime + delay with the same mapping). From then on
 * engine time = ctx time + offset, offset = time - ctxTime (EngineClock).
 *
 * Imported by the worklet: type-only imports outside this file's folder, no DOM, no Web Audio.
 */
import type { SoundEvent, SoundFxParams } from '../../core/sound/dsp/events';

export const PROCESSOR_NAME = 'pd-stroke-sound';

export type ToWorklet =
  | { t: 'seek'; time: number; ctxTime: number; keepTails: boolean }
  | { t: 'events'; events: readonly SoundEvent[] }
  /** Drop scheduled (not started) events from `from` timeline seconds on. */
  | { t: 'clear'; from: number }
  /** Silence: voices, schedule and effect tails; the clock keeps running. */
  | { t: 'reset' }
  | { t: 'fx'; fx: Partial<SoundFxParams> }
  | { t: 'sample'; id: string; channels: Float32Array[]; sampleRate: number }
  | { t: 'removeSample'; id: string }
  /** Debug peak meter on / off (posts `meter` about 10 times a second while on). */
  | { t: 'meter'; on: boolean };

export type FromWorklet = {
  t: 'meter';
  /** Largest |sample| since the last meter message. */
  peak: number;
  /** Engine (timeline) seconds. */
  time: number;
  voices: number;
  pending: number;
  /** Blocks rendered / skipped as idle since the last meter message. */
  blocks: number;
  idle: number;
};

export interface WorkletOptions {
  fx?: Partial<SoundFxParams>;
  meter?: boolean;
}

/** Engine time <-> AudioContext time (see the header). */
export class EngineClock {
  /** engine seconds = ctx seconds + offset. A fresh worklet seeks to its own currentTime: offset 0. */
  offset = 0;

  /** A seek message putting timeline `time` at AudioContext `ctxTime`. */
  seek(time: number, ctxTime: number, keepTails: boolean): ToWorklet {
    this.offset = time - ctxTime;
    return { t: 'seek', time, ctxTime, keepTails };
  }

  engineTime(ctxTime: number): number {
    return ctxTime + this.offset;
  }
}

/**
 * Which frames' events to post during playback: every frame from the start frame on is posted once,
 * a lookahead ahead of the audio clock, never past the range end `hi` (a loop wrap re-starts it).
 */
export class FrameScheduler {
  /** Next frame not posted yet. */
  next = 0;
  /** First frame of this run (resends never go before it). */
  first = 0;
  hi = Infinity;
  fps = 24;

  start(frame: number, hi: number, fps: number): void {
    this.first = this.next = Math.floor(frame);
    this.hi = Math.floor(hi);
    this.fps = Math.max(1, fps);
  }

  /** Frames due at timeline second `now` with `lookahead` seconds of margin: [from, to] inclusive, or null. */
  due(now: number, lookahead: number): [number, number] | null {
    const last = Math.min(this.hi, Math.floor((now + lookahead) * this.fps));
    if (last < this.next) return null;
    const r: [number, number] = [this.next, last];
    this.next = last + 1;
    return r;
  }

  /**
   * The document changed: frames not yet started at `now` get posted again. Returns the timeline
   * second from which already scheduled events must be cleared, or null when nothing was posted ahead.
   */
  rewind(now: number): number | null {
    const k = Math.max(this.first, Math.floor(now * this.fps) + 1);
    if (k >= this.next) return null;
    this.next = k;
    return k / this.fps;
  }
}

/** Lookahead for playback: enough for a throttled animation frame or two, at least two frames. */
export function playbackLookahead(fps: number): number {
  return Math.max(0.2, 2 / Math.max(1, fps));
}

/** Pen sample time (event timeStamp, ms) -> engine seconds, anchored at pen down, plus a lookahead. */
export function penTime(anchorEngine: number, anchorMs: number, timeStampMs: number): number {
  return anchorEngine + Math.max(0, timeStampMs - anchorMs) / 1000;
}

/** Live drawing lookahead (seconds). */
export const DRAW_LOOKAHEAD = 0.03;

/** Canvas px -> frame px (y down) under a 2D view (same maths as engine/camera.ts canvasToFrameNdc), into `out`. */
export function canvasToFramePx(
  px: number, py: number,
  v: { zoom: number; rotation: number; panX: number; panY: number; flip?: boolean },
  s: { frameW: number; frameH: number; canvasW: number; canvasH: number },
  fit: number, out: { x: number; y: number },
): void {
  const k = fit * v.zoom;
  const qx = px - s.canvasW / 2 - v.panX;
  const qy = s.canvasH / 2 - py + v.panY;
  const c = Math.cos(-v.rotation), sn = Math.sin(-v.rotation);
  let fx = (qx * c - qy * sn) / k;
  const fy = (qx * sn + qy * c) / k;
  if (v.flip) fx = -fx;
  out.x = fx + s.frameW / 2;
  out.y = s.frameH / 2 - fy;
}
