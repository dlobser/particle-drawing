/**
 * Offline stroke sound: the generator (generate.ts) feeding the same DSP engine live playback uses
 * (core/sound/dsp/engine.ts), frame by frame, sample-exact against frame numbers. Registered with
 * core's mixdown hook on import, so `renderAudioMix` (WAV export, video audio via io/render/audio.ts)
 * includes stroke sound whenever `settings.strokeSound` is on.
 *
 *   renderStrokeSound(doc, { first, last }, { sampleRate, channels, length }) -> [L, R] | null
 *
 * Starts PREROLL_SECONDS before `first` (never before frame 0 unless `first` is) so plucks, releases
 * and effect tails that began earlier are heard; output stops at the end of `last` (like clips).
 * Sample sources read the decoded registry (core/audio/pcm.ts).
 */
import { decodedAudio, type Pcm } from '../../core/audio/pcm';
import { SoundEngine } from '../../core/sound/dsp/engine';
import { setStrokeSoundMixer, type StrokeSoundMixRequest } from '../../core/sound/mixHook';
import { isStrokeSoundOn, soundFxOf } from '../../core/sound/model';
import type { PDDocument } from '../../core/types';
import { StrokeSoundGenerator, type SoundGenOptions } from './generate';

export const PREROLL_SECONDS = 4;

export interface StrokeSoundRenderOptions extends Partial<StrokeSoundMixRequest>, SoundGenOptions {
  /** Samples per asset (default: the decoded registry). */
  pcmOf?: (asset: string) => Pcm | undefined;
  /** Seconds rendered before `first` (default PREROLL_SECONDS). */
  preroll?: number;
}

/** Stroke sound for frames [first, last]; null when stroke sound is off or no Look has a sound style. */
export function renderStrokeSound(doc: PDDocument, range: { first: number; last: number }, opt: StrokeSoundRenderOptions = {}): Float32Array[] | null {
  if (!isStrokeSoundOn(doc.settings)) return null;
  const gen = new StrokeSoundGenerator(doc, opt);
  if (!gen.active) return null;
  const sr = opt.sampleRate ?? 48000;
  const fps = doc.settings.fps || 24;
  const nch = opt.channels ?? 2;
  const length = opt.length ?? Math.max(1, Math.ceil(((range.last - range.first + 1) / fps) * sr));
  const engine = new SoundEngine({ sampleRate: sr, fx: soundFxOf(doc.settings) });
  const pcmOf = opt.pcmOf ?? decodedAudio;
  for (const id of gen.assets()) {
    const p = pcmOf(id);
    if (p?.channels.length) engine.setSample(id, p.channels, p.sampleRate);
  }
  const first = Math.floor(range.first), last = Math.floor(range.last);
  const preFrames = Math.ceil((opt.preroll ?? PREROLL_SECONDS) * fps);
  const start = Math.max(first - preFrames, Math.min(first, 0));
  const outL = new Float32Array(length), outR = new Float32Array(length);
  const origin = Math.round((range.first / fps) * sr);
  engine.seek(start / fps);
  let bufL = new Float32Array(2048), bufR = new Float32Array(2048);
  let any = false;
  for (let f = start; f <= last; f++) {
    const events = gen.eventsForFrame(f);
    if (events.length) any = true;
    engine.schedule(events);
    const target = Math.round(((f + 1) / fps) * sr);
    const n = target - engine.position;
    if (n <= 0) continue;
    // nothing sounding and nothing to hear: skip the samples cheaply
    if (engine.idle && !events.length) {
      engine.seek(target / sr);
      continue;
    }
    if (n > bufL.length) {
      bufL = new Float32Array(n);
      bufR = new Float32Array(n);
    }
    const at = engine.position - origin;
    engine.process(bufL, bufR, n);
    for (let i = 0; i < n; i++) {
      const j = at + i;
      if (j < 0 || j >= length) continue;
      outL[j] = bufL[i];
      outR[j] = bufR[i];
    }
  }
  if (!any) return null;
  if (nch === 1) {
    for (let j = 0; j < length; j++) outL[j] = (outL[j] + outR[j]) / 2;
    return [outL];
  }
  return [outL, outR];
}

setStrokeSoundMixer((doc, range, req) => renderStrokeSound(doc, range, req));
