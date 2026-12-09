/**
 * The contract between the stroke sound event generator (engine/sound, core/sound/live.ts) and the
 * DSP engine (./engine.ts): plain, structured-clone-friendly objects, so a worklet can receive them
 * through `port.postMessage` unchanged.
 *
 *   SoundEvent  one grain / note: when (timeline seconds), how long, which source, pitch, level, pan,
 *               tone, effect sends, seed.
 *   SoundFxParams  the master bus: gain, echo (delay with feedback), reverb.
 *
 * Self-contained: nothing outside src/core/sound/dsp/ may be imported here.
 */

/** Built-in sources: oscillators, a plucked string (Karplus-Strong), or a registered sample. */
export type SoundWave = 'sine' | 'saw' | 'noise' | 'pluck' | 'sample';

export const SOUND_WAVES: readonly SoundWave[] = ['sine', 'saw', 'noise', 'pluck', 'sample'];

export interface SoundEvent {
  /** Start, in timeline seconds (frame / fps). The engine starts it at the matching sample. */
  time: number;
  /** Length in seconds (a grain, or the ring time of a pluck). */
  dur: number;
  wave: SoundWave;
  /** Pitch in Hz (oscillators, pluck; noise: band centre). */
  freq: number;
  /** Sample playback rate (1 = original pitch). Only for 'sample'. */
  rate: number;
  /** Sample id (an asset id registered with SoundEngine.setSample). Only for 'sample'. */
  sample?: string;
  /** Read position in the sample, seconds. Only for 'sample'. */
  offset: number;
  /** Linear gain. */
  gain: number;
  /** -1 (left) .. 1 (right). */
  pan: number;
  /** 0 (dark) .. 1 (open): low-pass cutoff. */
  tone: number;
  /** Grain window: fraction of the length used by each of the fade in / fade out (0..0.5). */
  shape: number;
  /** Effect sends, 0..1. */
  echo: number;
  reverb: number;
  /** 32-bit seed (noise, pluck excitation). */
  seed: number;
  /** Source stroke id (bookkeeping; the DSP ignores it). */
  stroke?: string;
}

export interface EchoParams {
  /** Delay time, seconds (0.01..2). */
  time: number;
  /** 0..0.95. */
  feedback: number;
  /** Brightness of the repeats, 0..1. */
  tone: number;
  /** Alternate repeats left / right. */
  pingPong: boolean;
  /** Return level. */
  level: number;
}

export interface ReverbParams {
  /** Room size 0..1. */
  size: number;
  /** High damping 0..1. */
  damping: number;
  /** Stereo width 0..1. */
  width: number;
  /** Return level. */
  level: number;
}

export interface SoundFxParams {
  /** Master gain of the stroke sound bus. */
  master: number;
  echo: EchoParams;
  reverb: ReverbParams;
}

export const DEFAULT_FX: SoundFxParams = {
  master: 0.8,
  echo: { time: 0.35, feedback: 0.35, tone: 0.6, pingPong: true, level: 0.7 },
  reverb: { size: 0.7, damping: 0.4, width: 1, level: 0.6 },
};

/** Fill missing fields of partial effect params. */
export function completeFx(p?: Partial<{ master: number; echo: Partial<EchoParams>; reverb: Partial<ReverbParams> }>): SoundFxParams {
  return {
    master: finite(p?.master, DEFAULT_FX.master),
    echo: {
      time: finite(p?.echo?.time, DEFAULT_FX.echo.time),
      feedback: finite(p?.echo?.feedback, DEFAULT_FX.echo.feedback),
      tone: finite(p?.echo?.tone, DEFAULT_FX.echo.tone),
      pingPong: typeof p?.echo?.pingPong === 'boolean' ? p.echo.pingPong : DEFAULT_FX.echo.pingPong,
      level: finite(p?.echo?.level, DEFAULT_FX.echo.level),
    },
    reverb: {
      size: finite(p?.reverb?.size, DEFAULT_FX.reverb.size),
      damping: finite(p?.reverb?.damping, DEFAULT_FX.reverb.damping),
      width: finite(p?.reverb?.width, DEFAULT_FX.reverb.width),
      level: finite(p?.reverb?.level, DEFAULT_FX.reverb.level),
    },
  };
}

function finite(v: unknown, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

/** Equal-tempered pitch: MIDI note number -> Hz. */
export const noteHz = (note: number): number => 440 * Math.pow(2, (note - 69) / 12);
