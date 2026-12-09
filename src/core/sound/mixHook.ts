/**
 * Hook for the stroke sound mixdown. Stroke sound needs evaluated strokes (keyed values, shape keys,
 * drivers), which live in the engine; core must not import the engine. engine/sound/mixdown.ts
 * registers its renderer here when it is imported (the engine index and io/render/audio.ts import
 * it), and core/audio/mix.ts `renderAudioMix` adds its output to the clip mix.
 */
import type { PDDocument } from '../types';

export interface StrokeSoundMixRequest {
  sampleRate: number;
  channels: 1 | 2;
  /** Output length in samples (frames [first, last] at sampleRate). */
  length: number;
}

/** Render stroke sound for frames [first, last]; null when nothing sounds. */
export type StrokeSoundMixer = (doc: PDDocument, range: { first: number; last: number }, req: StrokeSoundMixRequest) => Float32Array[] | null;

let mixer: StrokeSoundMixer | null = null;

export function setStrokeSoundMixer(fn: StrokeSoundMixer | null): void {
  mixer = fn;
}

export function strokeSoundMixer(): StrokeSoundMixer | null {
  return mixer;
}
