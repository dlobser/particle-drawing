/**
 * Audio layers rendered offline (spec: "Rendered offline to WAV and muxed"). Mixes
 * settings.audio = [{ asset, offset (frames), volume, muted }] for a frame range with an
 * OfflineAudioContext, so the result lines up with the frames exactly.
 */
import type { PDDocument } from '../../core/types';
import { audioTrackList, clipsOf, decodedAudio, renderAudioMix, setDecodedAudio } from '../../core/audio';
import { isStrokeSoundOn, soundStylesOf } from '../../core/sound/model';
// registers the stroke sound mixdown with renderAudioMix (core/sound/mixHook.ts)
import '../../engine/sound/mixdown';

export interface AudioClip {
  asset: string;
  offset: number;
  volume?: number;
  muted?: boolean;
}

export const audioClips = (doc: PDDocument): AudioClip[] => (Array.isArray(doc.settings.audio) ? (doc.settings.audio as AudioClip[]) : []).filter((c) => !c.muted && c.asset);

export interface MixedAudio {
  sampleRate: number;
  channels: Float32Array[];
}

/**
 * Mix the audio tracks for frames [first, last] (inclusive), plus stroke sound when
 * `settings.strokeSound` is on (engine/sound/mixdown.ts). Null when there is no audio.
 * Decodes any sound not decoded yet, then uses core's offline mixdown (clips, gain, fades, keyed
 * volume, mute / solo: core/audio/mix.ts), the same maths as playback and the audio signals.
 */
export async function renderAudio(doc: PDDocument, first: number, last: number, sampleRate = 48000): Promise<MixedAudio | null> {
  const used = new Set(audioTrackList(doc).flatMap((t) => clipsOf(t).map((c) => c.asset)));
  // stroke sound (settings.strokeSound): its sound assets need decoding too, and it may be the only audio
  const strokeSound = isStrokeSoundOn(doc.settings);
  if (strokeSound) for (const look of doc.looks) for (const st of soundStylesOf(look)) if (st.source === 'sample' && st.asset) used.add(st.asset);
  if (!used.size && !strokeSound) return null;
  if (typeof OfflineAudioContext !== 'undefined') {
    const dec = new OfflineAudioContext(2, 1, sampleRate);
    for (const id of used) {
      if (decodedAudio(id)) continue;
      const asset = doc.assets.find((a) => a.id === id);
      if (!asset?.dataUrl) continue;
      try {
        const buf = await dec.decodeAudioData(await (await fetch(asset.dataUrl)).arrayBuffer());
        setDecodedAudio(id, { sampleRate: buf.sampleRate, channels: Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c)) });
      } catch (e) {
        console.warn('[render] audio clip could not be decoded', asset.name, e);
      }
    }
  }
  return renderAudioMix(doc, { first, last }, { sampleRate });
}

/** Previous single-sound mixer (Web Audio graph), kept for reference; renderAudio no longer uses it. */
export async function renderAudioLegacy(doc: PDDocument, first: number, last: number, sampleRate = 48000): Promise<MixedAudio | null> {
  const clips = audioClips(doc);
  if (!clips.length || typeof OfflineAudioContext === 'undefined') return null;
  const fps = doc.settings.fps || 24;
  const duration = (last - first + 1) / fps;
  const length = Math.max(1, Math.ceil(duration * sampleRate));
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  let any = false;
  for (const clip of clips) {
    const asset = doc.assets.find((a) => a.id === clip.asset);
    if (!asset?.dataUrl) continue;
    try {
      const bytes = await (await fetch(asset.dataUrl)).arrayBuffer();
      const buf = await ctx.decodeAudioData(bytes);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = clip.volume ?? 1;
      src.connect(gain).connect(ctx.destination);
      // clip starts at frame `offset`; the render starts at frame `first`
      const at = (clip.offset - first) / fps;
      if (at >= 0) src.start(at);
      else src.start(0, -at);
      any = true;
    } catch (e) {
      console.warn('[render] audio clip could not be decoded', asset.name, e);
    }
  }
  if (!any) return null;
  const out = await ctx.startRendering();
  return { sampleRate, channels: [out.getChannelData(0).slice(), out.getChannelData(Math.min(1, out.numberOfChannels - 1)).slice()] };
}

/** 16-bit PCM WAV. */
export function encodeWav(a: MixedAudio): Uint8Array {
  const ch = a.channels.length;
  const n = a.channels[0]?.length ?? 0;
  const bytes = new Uint8Array(44 + n * ch * 2);
  const dv = new DataView(bytes.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => (bytes[o + i] = c.charCodeAt(0)));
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
