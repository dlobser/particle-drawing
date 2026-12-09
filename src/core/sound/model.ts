/**
 * Stroke sound ("sound styles", docs/DECISIONS.md "Stroke sound"): a Look style of type `sound`
 * makes every stroke using that Look sound while it is on screen, by granular synthesis driven by the
 * stroke's data. Hidden and inert unless the document setting `settings.strokeSound` is true: then
 * nothing is generated, mixed or rendered, and exports are byte-identical to a build without it.
 *
 *   look.styles = [..., { type: 'sound', source: 'synth', wave: 'sine', level: 0.5, ..., map: {
 *     pitch: { input: 'y', amount: 1 }, pan: { input: 'x', amount: 1 }, ... } }]
 *   settings.strokeSound = true
 *   settings.soundFx = { master, maxGrains, echo: { time, feedback, tone, pingPong, level },
 *                        reverb: { size, damping, width, level } }
 *
 * Every field is optional in the file: readers fill defaults from DEFAULT_SOUND_STYLE /
 * DEFAULT_SOUND_FX (the property registry declares the same values: soundStyle.props.ts,
 * strokeSound.props.ts). Unknown fields stay in the file (plain JSON, like every other style).
 */
import type { LookStyle, Settings } from '../types';
import { completeFx, type SoundFxParams } from './dsp/events';

export const SOUND_STYLE = 'sound';
/** Path of the enable switch under settings (owner `settings`). */
export const STROKE_SOUND_PATH = 'strokeSound';
/** Path of the master effects under settings. */
export const SOUND_FX_PATH = 'soundFx';

/** Stroke data a sound parameter can follow, each normalised to 0..1. */
export const SOUND_INPUTS = [
  'none', 'x', 'y', 'depth', 'pressure', 'speed', 'tilt', 'width', 'brightness', 'opacity', 'curvature', 'change', 'arc',
  'user1', 'user2', 'user3', 'user4',
] as const;
export type SoundInput = (typeof SOUND_INPUTS)[number];

export const SOUND_INPUT_LABELS: Record<SoundInput, string> = {
  none: 'None', x: 'Position X (left to right)', y: 'Position Y (bottom to top)', depth: 'Depth (distance from camera)',
  pressure: 'Pen pressure', speed: 'Drawing speed', tilt: 'Pen tilt (1 = upright)', width: 'Width', brightness: 'Brightness',
  opacity: 'Opacity', curvature: 'Curvature / wobble', change: 'Change since last frame', arc: 'Position along the line',
  user1: 'User 1', user2: 'User 2', user3: 'User 3', user4: 'User 4',
};

/** Sound parameters a mapping can drive. */
export const SOUND_TARGETS = ['pitch', 'level', 'swell', 'pan', 'tone', 'distance', 'spread', 'density', 'grain', 'scan'] as const;
export type SoundTarget = (typeof SOUND_TARGETS)[number];

export const SOUND_TARGET_LABELS: Record<SoundTarget, string> = {
  pitch: 'Pitch (x pitch range)', level: 'Level', swell: 'Level (second input)', pan: 'Pan', tone: 'Tone',
  distance: 'Distance (quieter, darker, more reverb)', spread: 'Random pitch spread', density: 'Grain density',
  grain: 'Grain length', scan: 'Sample read position',
};

export interface SoundMapEntry {
  input: SoundInput;
  /** -1..1 (negative inverts). */
  amount: number;
}

export type SoundMap = Record<SoundTarget, SoundMapEntry>;

export type SoundSource = 'synth' | 'sample';
export type SynthWave = 'sine' | 'saw' | 'noise' | 'pluck';
export type SustainMode = 'seconds' | 'infinite';
export type PitchQuantize = 'none' | 'chromatic' | 'major' | 'minor' | 'pentatonic';

/** A sound style with every field present (what the generator reads). */
export interface SoundStyleParams {
  type: 'sound';
  enabled: boolean;
  /** Built-in synth or an imported sound asset (granulated). */
  source: SoundSource;
  wave: SynthWave;
  /** Sound asset id (doc.assets, decoded registry core/audio/pcm.ts) for source 'sample'. */
  asset: string;
  /** Linear level. */
  level: number;
  /** Base pitch as a MIDI note (57 = A3, 220 Hz). For samples: the note at which they play unchanged. */
  note: number;
  /** Semitones covered by a full-scale pitch input (y bottom..top with amount 1 = +-range/2). */
  pitchRange: number;
  quantize: PitchQuantize;
  /** Seconds from the line appearing to full level. */
  attack: number;
  /** 'seconds': sounds `sustain` seconds then releases; 'infinite': as long as the line is on screen. */
  sustainMode: SustainMode;
  sustain: number;
  /** Fade-out seconds. */
  release: number;
  /** Grains per second per stroke. */
  density: number;
  /** Grain length, seconds (plucks: ring time). */
  grainLength: number;
  /** Grain window fade fraction (0..0.5; 0.5 = Hann). */
  grainShape: number;
  /** Points sampled along each stroke (8..32). */
  points: number;
  /** Read-head sweeps along the line per second (0 = grains pick random points). */
  scanRate: number;
  /** Random offset of the read head, fraction of the line. */
  scanJitter: number;
  /** Base random pitch spread, semitones. */
  spread: number;
  /** Stereo width of the pan mapping 0..1. */
  panWidth: number;
  /** Base tone 0 (dark) .. 1 (open). */
  tone: number;
  /** Sample: start of the scanned part (fraction of the sound) and its length (fraction). */
  sampleStart: number;
  sampleRange: number;
  /** Effect sends 0..1. */
  echoSend: number;
  reverbSend: number;
  map: SoundMap;
  [extra: string]: unknown;
}

export const DEFAULT_SOUND_MAP: SoundMap = {
  pitch: { input: 'y', amount: 1 },
  level: { input: 'pressure', amount: 0.6 },
  swell: { input: 'change', amount: 0.3 },
  pan: { input: 'x', amount: 1 },
  tone: { input: 'brightness', amount: 0.4 },
  distance: { input: 'depth', amount: 1 },
  spread: { input: 'curvature', amount: 0.5 },
  density: { input: 'speed', amount: 0.3 },
  grain: { input: 'width', amount: 0.3 },
  scan: { input: 'arc', amount: 1 },
};

export const DEFAULT_SOUND_STYLE: SoundStyleParams = {
  type: 'sound',
  enabled: true,
  source: 'synth',
  wave: 'sine',
  asset: '',
  level: 0.5,
  note: 57,
  pitchRange: 24,
  quantize: 'none',
  attack: 0.05,
  sustainMode: 'seconds',
  sustain: 2,
  release: 0.6,
  density: 30,
  grainLength: 0.12,
  grainShape: 0.5,
  points: 16,
  scanRate: 0.25,
  scanJitter: 0.05,
  spread: 0.1,
  panWidth: 1,
  tone: 0.6,
  sampleStart: 0,
  sampleRange: 1,
  echoSend: 0.15,
  reverbSend: 0.25,
  map: DEFAULT_SOUND_MAP,
};

/** Master effects + budget as stored under settings.soundFx (all optional in the file). */
export interface SoundFxSettings extends SoundFxParams {
  /** Most grains started per frame; the quietest are dropped first. */
  maxGrains: number;
}

export const DEFAULT_SOUND_FX: SoundFxSettings = { ...completeFx(), maxGrains: 2000 };

export const isSoundStyle = (style: { type?: unknown } | null | undefined): boolean => style?.type === SOUND_STYLE;

/** Is stroke sound switched on for these (document or evaluated) settings? */
export function isStrokeSoundOn(settings: Settings | { [k: string]: unknown } | undefined | null): boolean {
  return settings?.[STROKE_SOUND_PATH] === true;
}

const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** A sound style with defaults filled in and values clamped (the stored object is not changed). */
export function resolveSoundStyle(style: LookStyle | Record<string, unknown>): SoundStyleParams {
  const s = style as Record<string, unknown>;
  const D = DEFAULT_SOUND_STYLE;
  const m = (s.map && typeof s.map === 'object' ? s.map : {}) as Record<string, Partial<SoundMapEntry> | undefined>;
  const map = {} as SoundMap;
  for (const t of SOUND_TARGETS) {
    const e = m[t];
    map[t] = { input: pick(e?.input, SOUND_INPUTS, D.map[t].input), amount: num(e?.amount, D.map[t].amount, -1, 1) };
  }
  return {
    ...s,
    type: 'sound',
    enabled: s.enabled !== false,
    source: pick(s.source, ['synth', 'sample'] as const, D.source),
    wave: pick(s.wave, ['sine', 'saw', 'noise', 'pluck'] as const, D.wave),
    asset: typeof s.asset === 'string' ? s.asset : D.asset,
    level: num(s.level, D.level, 0, 4),
    note: num(s.note, D.note, 0, 127),
    pitchRange: num(s.pitchRange, D.pitchRange, 0, 96),
    quantize: pick(s.quantize, ['none', 'chromatic', 'major', 'minor', 'pentatonic'] as const, D.quantize),
    attack: num(s.attack, D.attack, 0, 30),
    sustainMode: pick(s.sustainMode, ['seconds', 'infinite'] as const, D.sustainMode),
    sustain: num(s.sustain, D.sustain, 0, 3600),
    release: num(s.release, D.release, 0, 4),
    density: num(s.density, D.density, 0, 400),
    grainLength: num(s.grainLength, D.grainLength, 0.005, 8),
    grainShape: num(s.grainShape, D.grainShape, 0.01, 0.5),
    points: Math.round(num(s.points, D.points, 8, 32)),
    scanRate: num(s.scanRate, D.scanRate, 0, 20),
    scanJitter: num(s.scanJitter, D.scanJitter, 0, 1),
    spread: num(s.spread, D.spread, 0, 24),
    panWidth: num(s.panWidth, D.panWidth, 0, 1),
    tone: num(s.tone, D.tone, 0, 1),
    sampleStart: num(s.sampleStart, D.sampleStart, 0, 1),
    sampleRange: num(s.sampleRange, D.sampleRange, 0, 1),
    echoSend: num(s.echoSend, D.echoSend, 0, 1),
    reverbSend: num(s.reverbSend, D.reverbSend, 0, 1),
    map,
  };
}

/** Master effects and budget from (document or evaluated) settings, defaults filled in. */
export function soundFxOf(settings: Settings | { [k: string]: unknown } | undefined | null): SoundFxSettings {
  const raw = (settings?.[SOUND_FX_PATH] ?? {}) as Partial<SoundFxSettings> & Record<string, unknown>;
  const fx = completeFx(raw as Parameters<typeof completeFx>[0]);
  return { ...fx, maxGrains: Math.round(num(raw.maxGrains, DEFAULT_SOUND_FX.maxGrains, 1, 100000)) };
}

/** Sound styles of a Look that are enabled, resolved. */
export function soundStylesOf(look: { styles: LookStyle[] } | undefined | null): SoundStyleParams[] {
  if (!look) return [];
  const out: SoundStyleParams[] = [];
  for (const st of look.styles) if (isSoundStyle(st) && st.enabled !== false) out.push(resolveSoundStyle(st));
  return out;
}

/** A new sound style object (plain data for a Look), from defaults plus `fields`. */
export function createSoundStyle(fields: Partial<SoundStyleParams> = {}): SoundStyleParams {
  return resolveSoundStyle({ ...structuredClone(DEFAULT_SOUND_STYLE), ...structuredClone(fields), type: 'sound' });
}
