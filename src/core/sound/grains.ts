/**
 * From stroke data to grains (pure, shared by the timeline generator engine/sound/generate.ts and the
 * live pen generator ./live.ts, so drawing and playback sound alike).
 *
 *   inputs (all 0..1)  -> applySoundMap(style, inputs) -> GrainShape (pitch, gain, pan, tone, ...)
 *   GrainShape + time  -> makeGrainEvent(...)          -> SoundEvent for the DSP engine
 *
 * Mapping rules (amount a in -1..1, v the input; v' = v, or 1 - v when a < 0):
 *   pitch     note + a x pitchRange x (v - 0.5)        then the scale, then random spread
 *   level     level x mix(1, v', |a|)                  (also `swell`, a second level input)
 *   pan       a x (2v - 1) x panWidth
 *   tone      tone + a x (v - 0.5)
 *   distance  d = |a| v': gain / (1 + 3d), tone x (1 - 0.6d), reverb send + 0.5d
 *   spread    spread + a x v x 12 semitones (>= 0)
 *   density   x 2^(1.5 a (2v - 1));  grain length x 2^(a (2v - 1))
 *   scan      0.5 + a (v - 0.5)   (default input `arc`: the read head position along the line)
 * Input normalisation (normaliseWidth etc.) is here too so both generators agree.
 */
import type { SoundEvent, SoundWave } from './dsp/events';
import { noteHz } from './dsp/events';
import type { Rng } from './dsp/rand';
import { SOUND_INPUTS, type SoundInput, type SoundStyleParams, type SustainMode } from './model';

/** The inputs a mapping can read (every SoundInput but 'none'), 0..1. */
export type SoundInputs = Record<Exclude<SoundInput, 'none'>, number>;

/** Inputs in a fixed order (packed per-point arrays use this index). */
export const INPUT_KEYS = SOUND_INPUTS.filter((k): k is Exclude<SoundInput, 'none'> => k !== 'none');
export const INPUT_COUNT = INPUT_KEYS.length;
export const INPUT_INDEX = Object.fromEntries(INPUT_KEYS.map((k, i) => [k, i])) as Record<Exclude<SoundInput, 'none'>, number>;

/** Inputs for a point without data: centre of frame, full pressure, upright pen, at rest. */
export function neutralInputs(): SoundInputs {
  return {
    x: 0.5, y: 0.5, depth: 0, pressure: 1, speed: 0, tilt: 1, width: 0.3, brightness: 1, opacity: 1, curvature: 0, change: 0, arc: 0,
    user1: 0, user2: 0, user3: 0, user4: 0,
  };
}

const clamp01 = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0);

/** Width in units -> 0..1 (8 units ~ 0.33, 40 ~ 0.86). */
export const normaliseWidth = (w: number) => clamp01(1 - Math.exp(-Math.max(0, w) / 20));
/** Pen speed in units per second -> 0..1 (3000 units/s = 1, the brush's speedMax). */
export const normaliseSpeed = (unitsPerSecond: number) => clamp01(unitsPerSecond / 3000);
/** Turn per unit of length (radians / unit) -> 0..1 (a 20-unit radius reads 1, as in brush dynamics). */
export const normaliseCurvature = (radPerUnit: number) => clamp01(Math.abs(radPerUnit) * 20);
/** Movement since the previous frame in frame pixels -> 0..1. */
export const normaliseChange = (px: number) => clamp01(1 - Math.exp(-Math.max(0, px) / 8));
/** Perceived brightness of a colour (Rec. 709 luma) x brightness channel -> 0..1. */
export const normaliseBrightness = (rgb: ArrayLike<number>, mul = 1) => clamp01((0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) * mul);
/** Pen tilt from tiltX / tiltY degrees -> 1 upright .. 0 flat (as brush dynamics). */
export function normaliseTilt(tiltXDeg: number, tiltYDeg: number): number {
  const d = Math.PI / 180;
  const tx = Math.tan(Math.max(-89.9, Math.min(89.9, tiltXDeg)) * d), ty = Math.tan(Math.max(-89.9, Math.min(89.9, tiltYDeg)) * d);
  return clamp01(Math.atan2(1, Math.hypot(tx, ty)) / (Math.PI / 2));
}

export interface GrainShape {
  /** Pitch as a MIDI note (fractional) before spread. */
  note: number;
  gain: number;
  pan: number;
  tone: number;
  /** Random pitch spread, semitones. */
  spread: number;
  densityMul: number;
  grainMul: number;
  /** Read position 0..1 (sample sources). */
  scan: number;
  reverbAdd: number;
}

const SCALES: Record<string, number[]> = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
};

/** Snap a note to a scale rooted at `root` (pitch class of the base note). */
export function quantizeNote(note: number, scale: string, root: number): number {
  const steps = SCALES[scale];
  if (!steps) return note;
  const r = Math.round(root);
  const rel = note - r;
  const oct = Math.floor(rel / 12);
  const pc = rel - oct * 12;
  let best = steps[0], bd = Infinity;
  for (const s of [...steps, 12]) {
    const d = Math.abs(pc - s);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return r + oct * 12 + best;
}

/** Apply a style's mapping to one point's inputs. */
export function applySoundMap(st: SoundStyleParams, inp: SoundInputs): GrainShape {
  const m = st.map;
  const val = (t: keyof SoundStyleParams['map']): number | null => {
    const e = m[t];
    return e.input === 'none' || e.amount === 0 ? null : inp[e.input];
  };
  const signedV = (t: keyof SoundStyleParams['map'], v: number) => (m[t].amount >= 0 ? v : 1 - v);
  let note = st.note, gain = st.level, pan = 0, tone = st.tone, spread = st.spread, densityMul = 1, grainMul = 1, scan = inp.arc, reverbAdd = 0;
  let v = val('pitch');
  if (v !== null) note += m.pitch.amount * st.pitchRange * (v - 0.5);
  if (st.quantize !== 'none') note = quantizeNote(note, st.quantize, st.note);
  for (const t of ['level', 'swell'] as const) {
    v = val(t);
    if (v !== null) gain *= 1 + Math.abs(m[t].amount) * (signedV(t, v) - 1);
  }
  v = val('pan');
  if (v !== null) pan = Math.max(-1, Math.min(1, m.pan.amount * (2 * v - 1))) * st.panWidth;
  v = val('tone');
  if (v !== null) tone = clamp01(tone + m.tone.amount * (v - 0.5));
  v = val('distance');
  if (v !== null) {
    const d = Math.abs(m.distance.amount) * signedV('distance', v);
    gain /= 1 + 3 * d;
    tone *= 1 - 0.6 * d;
    reverbAdd = 0.5 * d;
  }
  v = val('spread');
  if (v !== null) spread = Math.max(0, spread + m.spread.amount * v * 12);
  v = val('density');
  if (v !== null) densityMul = Math.pow(2, 1.5 * m.density.amount * (2 * v - 1));
  v = val('grain');
  if (v !== null) grainMul = Math.pow(2, m.grain.amount * (2 * v - 1));
  if (m.scan.input === 'none') scan = 0.5;
  else scan = clamp01(0.5 + m.scan.amount * (inp[m.scan.input] - 0.5));
  return { note, gain: Math.max(0, gain), pan, tone, spread, densityMul, grainMul, scan, reverbAdd };
}

/** Overlap compensation: grains per second x length overlap, so levels stay comparable. */
export function overlapGain(density: number, grainSeconds: number): number {
  const overlap = 0.5 * Math.max(0, density) * Math.max(0, grainSeconds);
  return 1 / Math.pow(Math.max(1, overlap), 0.75);
}

export const waveOf = (st: SoundStyleParams): SoundWave => (st.source === 'sample' ? 'sample' : st.wave);

/**
 * One grain. `env` is the stroke envelope at `time`; `sampleSeconds` the length of the style's
 * sound asset (0 / undefined when unknown: offset 0).
 */
export function makeGrainEvent(
  st: SoundStyleParams, g: GrainShape, time: number, env: number, rng: Rng, strokeId?: string, sampleSeconds?: number,
): SoundEvent {
  const note = g.note + rng.signed() * g.spread;
  const dur = Math.max(0.005, st.grainLength * g.grainMul);
  const wave = waveOf(st);
  const len = sampleSeconds && sampleSeconds > 0 ? sampleSeconds : 0;
  const offset = len * Math.min(1, st.sampleStart + g.scan * st.sampleRange);
  const panJitter = Math.min(0.2, g.spread * 0.02);
  return {
    time,
    dur,
    wave,
    freq: noteHz(note),
    rate: Math.pow(2, (note - st.note) / 12),
    sample: wave === 'sample' ? st.asset : undefined,
    offset: Math.max(0, Math.min(len, offset)),
    gain: g.gain * env * overlapGain(st.density * g.densityMul, dur),
    pan: Math.max(-1, Math.min(1, g.pan + rng.signed() * panJitter)),
    tone: g.tone,
    shape: st.grainShape,
    echo: st.echoSend,
    reverb: clamp01(st.reverbSend + g.reverbAdd),
    seed: rng.uint(),
    stroke: strokeId,
  };
}

/**
 * Stroke envelope at time t (seconds): attack from `appear`, then sustain (`seconds` mode: for
 * `sustain` seconds after the attack; `infinite`: until the line leaves, at `gone`), then a linear
 * release. 0 before the line appears and after the release.
 */
export function strokeEnvelope(
  t: number, appear: number, gone: number, st: { attack: number; sustainMode: SustainMode; sustain: number; release: number },
): number {
  const a = t - appear;
  if (a < 0) return 0;
  const att = st.attack > 0 ? Math.min(1, a / st.attack) : 1;
  const end = Math.min(st.sustainMode === 'seconds' ? appear + st.attack + st.sustain : Infinity, gone);
  if (t <= end) return att;
  if (!(st.release > 0)) return 0;
  const attAtEnd = st.attack > 0 ? Math.min(1, (end - appear) / st.attack) : 1;
  return attAtEnd * Math.max(0, 1 - (t - end) / st.release);
}

/** Seconds after `appear` from which a stroke is silent for good (Infinity when it can sound forever). */
export function silentAfter(st: { attack: number; sustainMode: SustainMode; sustain: number; release: number }): number {
  return st.sustainMode === 'seconds' ? st.attack + st.sustain + st.release : Infinity;
}
