/**
 * Offline mixdown of the audio tracks (spec "export": audio rendered offline and muxed). Pure maths
 * over the decoded samples (pcm.ts): clips with gain and fades, keyed track volume, mute / solo.
 * Sample-exact against frame numbers, so the result lines up with rendered frames.
 * With `settings.strokeSound` on, a full mix also adds stroke sound (core/sound, rendered by the
 * mixer that engine/sound registers through core/sound/mixHook.ts); off, the output is unchanged.
 *
 *   renderAudioMix(doc, { first: 0, last: 239 })      -> { sampleRate, channels: [L, R] } | null
 *   encodeWav16(renderAudioMix(doc, range)!)          -> WAV bytes
 */
import { evaluateTrackObject, type TrackLike } from '../../curves/keyframes';
import { SETTINGS_ID, type PDDocument } from '../types';
import { audibleTracks, audioTrackList, clipEnvelope, clipsOf, volumePath, type AudioTrackData } from './model';
import { decodedAudio, decodedSeconds, type Pcm } from './pcm';
import { isStrokeSoundOn } from '../sound/model';
import { strokeSoundMixer } from '../sound/mixHook';

export interface AudioMix {
  sampleRate: number;
  channels: Float32Array[];
}

export interface MixOptions {
  sampleRate?: number;
  /** Samples per asset (default: the decoded registry). */
  pcmOf?: (asset: string) => Pcm | undefined;
  /** Only these tracks (default all audible). */
  tracks?: AudioTrackData[];
  /** Ignore mute / solo (analysis of one track). */
  ignoreMute?: boolean;
  /** Ignore track volume (analysis). */
  ignoreVolume?: boolean;
  channels?: 1 | 2;
  /**
   * Add stroke sound (core/sound) when `settings.strokeSound` is on. Default: only for a full mix (no
   * `tracks`, mute and volume honoured), so per-track analysis (signals.ts) never hears strokes and
   * audio-driven strokes cannot feed back into themselves.
   */
  strokeSound?: boolean;
}

/** Track volume at a (fractional) frame: keyed `audioVolume.<id>` on the settings, else `volume`. */
export function trackVolumeAt(doc: PDDocument, track: AudioTrackData, frame: number): number {
  const path = volumePath(track.id);
  const tr = doc.tracks.find((t) => t.target === SETTINGS_ID && t.path === path && t.keys.length && !t.mute);
  if (tr) {
    const v = evaluateTrackObject(tr as TrackLike, frame);
    if (typeof v === 'number') return Math.max(0, v);
  }
  return Math.max(0, track.volume ?? 1);
}

function sampleAt(ch: Float32Array, x: number): number {
  const i = Math.floor(x);
  if (i < 0 || i >= ch.length) return 0;
  const f = x - i;
  return ch[i] + (i + 1 < ch.length ? (ch[i + 1] - ch[i]) * f : 0);
}

/** Mix frames [first, last] (inclusive). Null when nothing sounds or no samples are decoded. */
export function renderAudioMix(doc: PDDocument, range: { first: number; last: number }, opt: MixOptions = {}): AudioMix | null {
  const sr = opt.sampleRate ?? 48000;
  const fps = doc.settings.fps || 24;
  const pcmOf = opt.pcmOf ?? decodedAudio;
  const nch = opt.channels ?? 2;
  const all = opt.tracks ?? audioTrackList(doc);
  const tracks = opt.ignoreMute ? all : audibleTracks(all);
  const length = Math.max(1, Math.ceil(((range.last - range.first + 1) / fps) * sr));
  const out = Array.from({ length: nch }, () => new Float32Array(length));
  let any = false;
  for (const track of tracks) {
    // per-frame volume, linearly interpolated per sample
    const f0 = Math.floor(range.first), f1 = Math.ceil(range.last + 1);
    const vols = new Float32Array(f1 - f0 + 2);
    for (let f = f0; f <= f1 + 1; f++) vols[f - f0] = opt.ignoreVolume ? 1 : trackVolumeAt(doc, track, f);
    const volAt = (frame: number) => {
      const x = frame - f0;
      const i = Math.max(0, Math.min(vols.length - 2, Math.floor(x)));
      return vols[i] + (vols[i + 1] - vols[i]) * Math.max(0, Math.min(1, x - i));
    };
    for (const clip of clipsOf(track, decodedSeconds)) {
      const pcm = pcmOf(clip.asset);
      if (!pcm || !pcm.channels.length) continue;
      const srcLen = (pcm.channels[0].length) / pcm.sampleRate;
      const len = Math.min(clip.length, srcLen - clip.in);
      if (!(len > 0)) continue;
      // output sample range overlapping the clip
      const startS = ((clip.start - range.first) / fps) * sr;
      const j0 = Math.max(0, Math.ceil(startS));
      const j1 = Math.min(length, Math.floor(startS + len * sr));
      if (j1 <= j0) continue;
      any = true;
      const L = pcm.channels[0], R = pcm.channels[Math.min(1, pcm.channels.length - 1)];
      for (let j = j0; j < j1; j++) {
        const s = (j - startS) / sr; // seconds into the clip
        const g = clipEnvelope(clip, s) * volAt(range.first + (j / sr) * fps);
        if (g === 0) continue;
        const x = (clip.in + s) * pcm.sampleRate;
        const l = sampleAt(L, x), r = sampleAt(R, x);
        if (nch === 1) out[0][j] += ((l + r) / 2) * g;
        else {
          out[0][j] += l * g;
          out[1][j] += r * g;
        }
      }
    }
  }
  const withStrokes = opt.strokeSound ?? (!opt.tracks && !opt.ignoreMute && !opt.ignoreVolume);
  if (withStrokes && isStrokeSoundOn(doc.settings)) {
    const strokes = strokeSoundMixer()?.(doc, range, { sampleRate: sr, channels: nch, length });
    if (strokes) {
      any = true;
      for (let c = 0; c < nch; c++) {
        const src = strokes[Math.min(c, strokes.length - 1)], dst = out[c];
        for (let j = 0; j < length; j++) dst[j] += src[j] ?? 0;
      }
    }
  }
  return any ? { sampleRate: sr, channels: out } : null;
}

/** 16-bit PCM WAV bytes. */
export function encodeWav16(a: AudioMix): Uint8Array {
  const ch = a.channels.length;
  const n = a.channels[0]?.length ?? 0;
  const bytes = new Uint8Array(44 + n * ch * 2);
  const dv = new DataView(bytes.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF');
  dv.setUint32(4, 36 + n * ch * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, ch, true);
  dv.setUint32(24, a.sampleRate, true);
  dv.setUint32(28, a.sampleRate * ch * 2, true);
  dv.setUint16(32, ch * 2, true);
  dv.setUint16(34, 16, true);
  str(36, 'data');
  dv.setUint32(40, n * ch * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++, o += 2) {
      const v = Math.max(-1, Math.min(1, a.channels[c][i]));
      dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    }
  }
  return bytes;
}

/** Decode a 16-bit PCM WAV (tests, generated sounds). */
export function decodeWav16(bytes: Uint8Array): Pcm {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 12;
  let ch = 1, sr = 44100, bits = 16;
  while (o + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
    const size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') {
      ch = dv.getUint16(o + 10, true);
      sr = dv.getUint32(o + 12, true);
      bits = dv.getUint16(o + 22, true);
    } else if (id === 'data') {
      if (bits !== 16) throw new Error('Only 16-bit WAV is supported here');
      const n = Math.floor(size / (2 * ch));
      const channels = Array.from({ length: ch }, () => new Float32Array(n));
      for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) channels[c][i] = dv.getInt16(o + 8 + (i * ch + c) * 2, true) / 32768;
      return { sampleRate: sr, channels };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error('No audio data in the WAV');
}
