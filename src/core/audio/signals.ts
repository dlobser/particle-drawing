/**
 * Audio signals (spec "frames" > Audio as a driver): each audio track is analysed from its files
 * (never from live playback) into one value per frame: level, low / mid / high bands, a custom band
 * and detected beats. Each signal then gets gain, threshold and attack / release smoothing.
 *
 *   signalAt(doc, trackId, 'low', frame)  -> 0..1
 *
 * Analysis: the track's clips (clip gain and fades, not track volume) mixed to mono at 16 kHz;
 * RBJ biquad filters (low < 200 Hz, mid 200-2000 Hz, high > 2000 Hz, band = the track's custom
 * band); RMS per frame window; each signal normalised by its maximum over the track. Beats: onset
 * strength (rise of low+level energy over its recent average), peak-picked with a minimum gap.
 * Results are cached per track and recomputed when its clips, band, fps or decoded samples change.
 */
import type { Id, PDDocument } from '../types';
import { audioTrackList, clipEnd, clipsOf, findAudioTrack, type AudioTrackData, type SignalSettings } from './model';
import { renderAudioMix } from './mix';
import { decodedAudio, decodedSeconds, decodedVersion } from './pcm';

export const AUDIO_SIGNALS = ['level', 'low', 'mid', 'high', 'band', 'beat'] as const;
export type AudioSignal = (typeof AUDIO_SIGNALS)[number];

export const SIGNAL_LABELS: Record<AudioSignal, string> = {
  level: 'Level', low: 'Low', mid: 'Mid', high: 'High', band: 'Band', beat: 'Beat',
};

export const DEFAULT_SIGNAL: SignalSettings = { attack: 0, release: 2, gain: 1, threshold: 0 };
const DEFAULT_BEAT: SignalSettings = { attack: 0, release: 5, gain: 1, threshold: 0 };
export const DEFAULT_BAND: [number, number] = [60, 150];
export const ANALYSIS_RATE = 16000;

export function signalSettings(track: AudioTrackData, signal: string): SignalSettings {
  const base = signal === 'beat' ? DEFAULT_BEAT : DEFAULT_SIGNAL;
  return { ...base, ...(track.signals?.[signal] ?? {}) };
}

export interface TrackAnalysis {
  /** Frames analysed (from frame 0). */
  frames: number;
  raw: Record<AudioSignal, Float32Array>;
}

// ---------------------------------------------------------------- filters

interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }

/** RBJ cookbook biquads. */
export function biquad(type: 'lowpass' | 'highpass', f0: number, sr: number, q = Math.SQRT1_2): Biquad {
  const w = (2 * Math.PI * Math.min(f0, sr * 0.45)) / sr;
  const cw = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  if (type === 'lowpass') return { b0: (1 - cw) / 2 / a0, b1: (1 - cw) / a0, b2: (1 - cw) / 2 / a0, a1: (-2 * cw) / a0, a2: (1 - alpha) / a0 };
  return { b0: (1 + cw) / 2 / a0, b1: -(1 + cw) / a0, b2: (1 + cw) / 2 / a0, a1: (-2 * cw) / a0, a2: (1 - alpha) / a0 };
}

export function applyBiquad(x: Float32Array, f: Biquad): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = f.b0 * x[i] + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** RMS per frame window. */
export function framesRms(x: Float32Array, sr: number, fps: number, frames: number): Float32Array {
  const out = new Float32Array(frames);
  const per = sr / fps;
  for (let f = 0; f < frames; f++) {
    const a = Math.floor(f * per), b = Math.min(x.length, Math.floor((f + 1) * per));
    let s = 0;
    for (let i = a; i < b; i++) s += x[i] * x[i];
    out[f] = b > a ? Math.sqrt(s / (b - a)) : 0;
  }
  return out;
}

function normalise(a: Float32Array): Float32Array {
  let m = 0;
  for (const v of a) if (v > m) m = v;
  if (m > 1e-9) for (let i = 0; i < a.length; i++) a[i] /= m;
  return a;
}

/** Onsets: positive rise of energy over its recent mean, peak-picked (1 at beats, else 0). */
export function detectBeats(energy: Float32Array, fps: number): Float32Array {
  const n = energy.length;
  const onset = new Float32Array(n);
  const win = Math.max(2, Math.round(fps / 3));
  for (let i = 1; i < n; i++) {
    let mean = 0, c = 0;
    for (let k = Math.max(0, i - win); k < i; k++, c++) mean += energy[k];
    mean = c ? mean / c : 0;
    onset[i] = Math.max(0, energy[i] - mean * 1.15 - 0.02);
  }
  normalise(onset);
  const out = new Float32Array(n);
  const gap = Math.max(2, Math.round(fps / 8));
  let last = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = onset[i];
    if (v < 0.3 || i - last < gap) continue;
    if (v >= (onset[i - 1] ?? 0) && v >= (onset[i + 1] ?? 0)) {
      out[i] = 1;
      last = i;
    }
  }
  return out;
}

// ---------------------------------------------------------------- analysis + cache

function trackKey(doc: PDDocument, t: AudioTrackData): string {
  const clips = clipsOf(t, decodedSeconds);
  const assets = clips.map((c) => {
    const p = decodedAudio(c.asset);
    return p ? `${p.sampleRate}:${p.channels[0]?.length ?? 0}` : 'x';
  });
  return JSON.stringify([clips, assets, t.band ?? DEFAULT_BAND, doc.settings.fps]);
}

/** Analyse one track (no cache). */
export function analyseTrack(doc: PDDocument, track: AudioTrackData): TrackAnalysis {
  const fps = doc.settings.fps || 24;
  const clips = clipsOf(track, decodedSeconds).filter((c) => Number.isFinite(c.length));
  const lastFrame = Math.ceil(Math.max(0, ...clips.map((c) => clipEnd(c, fps))));
  const frames = Math.max(1, lastFrame + 1);
  const empty = (): TrackAnalysis => {
    const z = () => new Float32Array(frames);
    return { frames, raw: { level: z(), low: z(), mid: z(), high: z(), band: z(), beat: z() } };
  };
  if (!clips.length) return empty();
  const mix = renderAudioMix(doc, { first: 0, last: frames - 1 }, { sampleRate: ANALYSIS_RATE, tracks: [{ ...track, clips }], ignoreMute: true, ignoreVolume: true, channels: 1, strokeSound: false });
  if (!mix) return empty();
  const x = mix.channels[0];
  const sr = ANALYSIS_RATE;
  const lp = (f: number, s: Float32Array) => applyBiquad(s, biquad('lowpass', f, sr));
  const hp = (f: number, s: Float32Array) => applyBiquad(s, biquad('highpass', f, sr));
  const [b0, b1] = track.band ?? DEFAULT_BAND;
  const level = framesRms(x, sr, fps, frames);
  const low = framesRms(lp(200, lp(200, x)), sr, fps, frames);
  const mid = framesRms(lp(2000, hp(200, x)), sr, fps, frames);
  const high = framesRms(hp(2000, hp(2000, x)), sr, fps, frames);
  const band = framesRms(lp(Math.max(b0, b1), hp(Math.min(b0, b1), x)), sr, fps, frames);
  // beats from the low band and overall level (kick drums and accents)
  const energy = new Float32Array(frames);
  const nl = normalise(Float32Array.from(low)), nv = normalise(Float32Array.from(level));
  for (let i = 0; i < frames; i++) energy[i] = 0.6 * nl[i] + 0.4 * nv[i];
  const beat = detectBeats(energy, fps);
  return { frames, raw: { level: normalise(level), low: normalise(low), mid: normalise(mid), high: normalise(high), band: normalise(band), beat } };
}

const analyses = new Map<Id, { key: string; a: TrackAnalysis }>();
const processed = new Map<string, Float32Array>();

/** Cached analysis of a track (recomputed when its clips, band or decoded samples change). */
export function trackAnalysis(doc: PDDocument, track: AudioTrackData): TrackAnalysis {
  const key = trackKey(doc, track);
  const hit = analyses.get(track.id);
  if (hit && hit.key === key) return hit.a;
  const a = analyseTrack(doc, track);
  analyses.set(track.id, { key, a });
  for (const k of [...processed.keys()]) if (k.startsWith(track.id + '|')) processed.delete(k);
  return a;
}

/** Gain, threshold, then one-pole attack / release smoothing (frames). */
export function processSignal(raw: Float32Array, s: SignalSettings): Float32Array {
  const out = new Float32Array(raw.length);
  const ka = s.attack > 0 ? 1 - Math.exp(-1 / s.attack) : 1;
  const kr = s.release > 0 ? 1 - Math.exp(-1 / s.release) : 1;
  const thr = Math.min(0.999, Math.max(0, s.threshold));
  let y = 0;
  for (let i = 0; i < raw.length; i++) {
    let v = Math.min(1, Math.max(0, raw[i] * s.gain));
    if (thr > 0) v = Math.max(0, (v - thr) / (1 - thr));
    y += (v - y) * (v > y ? ka : kr);
    out[i] = y;
  }
  return out;
}

/** Processed per-frame values of one signal of a track. */
export function signalFrames(doc: PDDocument, track: AudioTrackData, signal: AudioSignal): Float32Array {
  const a = trackAnalysis(doc, track);
  const s = signalSettings(track, signal);
  const key = `${track.id}|${signal}|${s.attack}|${s.gain}|${s.release}|${s.threshold}|${a.frames}|${decodedVersion()}`;
  let p = processed.get(key);
  if (!p || analyses.get(track.id)?.a !== a) {
    p = processSignal(a.raw[signal], s);
    if (processed.size > 256) processed.clear();
    processed.set(key, p);
  }
  return p;
}

export const isAudioSignal = (s: string): s is AudioSignal => (AUDIO_SIGNALS as readonly string[]).includes(s);

/** Signal value at a (fractional) frame; 0 outside the track or before its samples are decoded. */
export function signalAt(doc: PDDocument, trackIdOrName: string, signal: string, frame: number): number {
  const track = findAudioTrack(doc, trackIdOrName);
  if (!track || !isAudioSignal(signal)) return 0;
  const p = signalFrames(doc, track, signal);
  if (!(frame >= 0) || frame > p.length - 1) return 0;
  const i = Math.floor(frame), f = frame - i;
  return p[i] + (i + 1 < p.length ? (p[i + 1] - p[i]) * f : 0);
}

/** Forget cached analyses of tracks that no longer exist. */
export function pruneSignalCache(doc: PDDocument): void {
  const ids = new Set(audioTrackList(doc).map((t) => t.id));
  for (const id of [...analyses.keys()]) if (!ids.has(id)) analyses.delete(id);
}
