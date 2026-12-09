/**
 * Built-in sound style presets (plain data). A preset is a partial sound style: apply it with
 * `soundStyleFromPreset(id)` (a complete style object to put in a Look) or merge `preset.style` over
 * an existing style. Ids are stable (saved files and UI may refer to them).
 *
 *   listSoundPresets()                     -> [{ id, name, description, style }]
 *   soundStyleFromPreset('reed-pluck')     -> SoundStyleParams (defaults + preset)
 */
import { createSoundStyle, DEFAULT_SOUND_MAP, type SoundMap, type SoundStyleParams } from './model';

export interface SoundPreset {
  id: string;
  name: string;
  description: string;
  style: Partial<SoundStyleParams>;
}

const map = (patch: Partial<SoundMap>): SoundMap => ({ ...structuredClone(DEFAULT_SOUND_MAP), ...patch });

export const SOUND_PRESETS: readonly SoundPreset[] = [
  {
    id: 'reed-pluck',
    name: 'Reed Pluck',
    description: 'Plucked strings: each line rings a few notes on a pentatonic scale, higher up the frame; pressure plays louder.',
    style: {
      source: 'synth', wave: 'pluck', level: 1.2, note: 52, pitchRange: 30, quantize: 'pentatonic', tone: 0.7,
      attack: 0, sustainMode: 'seconds', sustain: 1.2, release: 0.8,
      density: 5, grainLength: 1.6, grainShape: 0.5, scanRate: 0.8, scanJitter: 0.02, spread: 0,
      echoSend: 0.2, reverbSend: 0.3,
      map: map({ spread: { input: 'curvature', amount: 0 }, density: { input: 'speed', amount: 0.5 }, grain: { input: 'width', amount: 0.4 } }),
    },
  },
  {
    id: 'moth-flutter',
    name: 'Moth Flutter',
    description: 'Soft fluttering sine grains that follow the line while it is on screen; wobbly lines flutter wider.',
    style: {
      source: 'synth', wave: 'sine', level: 0.45, note: 72, pitchRange: 18, quantize: 'none', tone: 0.8,
      attack: 0.3, sustainMode: 'infinite', sustain: 2, release: 1.2,
      density: 60, grainLength: 0.05, grainShape: 0.5, scanRate: 1.5, scanJitter: 0.15, spread: 0.6,
      echoSend: 0.1, reverbSend: 0.45,
      map: map({ spread: { input: 'curvature', amount: 1 }, swell: { input: 'change', amount: 0.6 }, density: { input: 'speed', amount: 0.6 } }),
    },
  },
  {
    id: 'dust',
    name: 'Dust',
    description: 'Crackling filtered noise: brighter lines hiss, distant ones rustle into the reverb.',
    style: {
      source: 'synth', wave: 'noise', level: 0.5, note: 84, pitchRange: 24, quantize: 'none', tone: 0.55,
      attack: 0.05, sustainMode: 'seconds', sustain: 3, release: 1,
      density: 90, grainLength: 0.02, grainShape: 0.3, scanRate: 0, scanJitter: 0, spread: 4,
      echoSend: 0.05, reverbSend: 0.35,
      map: map({ tone: { input: 'brightness', amount: 0.8 }, density: { input: 'width', amount: 0.6 }, grain: { input: 'pressure', amount: 0.3 } }),
    },
  },
  {
    id: 'tape-scrub',
    name: 'Tape Scrub',
    description: 'Granulates a sound asset: the position along the line scrubs through the sound; height bends the pitch. Pick a sound for the style.',
    style: {
      source: 'sample', wave: 'sine', level: 0.8, note: 60, pitchRange: 12, quantize: 'none', tone: 0.75,
      attack: 0.02, sustainMode: 'seconds', sustain: 2.5, release: 0.5,
      density: 40, grainLength: 0.09, grainShape: 0.4, scanRate: 0.4, scanJitter: 0.01, spread: 0.05,
      sampleStart: 0, sampleRange: 1, echoSend: 0.25, reverbSend: 0.2,
      map: map({ scan: { input: 'arc', amount: 1 }, swell: { input: 'change', amount: 0.4 }, grain: { input: 'speed', amount: -0.4 } }),
    },
  },
];

export function listSoundPresets(): readonly SoundPreset[] {
  return SOUND_PRESETS;
}

export function soundPreset(id: string): SoundPreset | undefined {
  return SOUND_PRESETS.find((p) => p.id === id);
}

/** A complete sound style (defaults + the preset), ready to add to a Look. Unknown id = defaults. */
export function soundStyleFromPreset(id: string, extra: Partial<SoundStyleParams> = {}): SoundStyleParams {
  return createSoundStyle({ ...(soundPreset(id)?.style ?? {}), ...extra, preset: id });
}
