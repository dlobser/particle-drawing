/**
 * Audio layers: WAV / MP3 / OGG kept in doc.assets (inline data URL), listed in
 * settings.audio = [{ id, name, asset, offset, volume, muted }]. Web Audio playback in sync with the
 * playhead, scrub (a short slice per frame change) and waveform peaks for the Frames panel.
 */
import { mutate, newId, SETTINGS_ID, type Asset, type Id, type PDDocument } from '../../core';
import { docStore } from '../state/session';

export interface AudioTrack {
  id: Id;
  name: string;
  asset: Id;
  /** Frame where the sound starts. */
  offset: number;
  volume: number;
  muted?: boolean;
}

export function audioTracks(doc: PDDocument): AudioTrack[] {
  const a = doc.settings.audio;
  return Array.isArray(a) ? (a as AudioTrack[]) : [];
}

/** Peaks per second of audio stored for the waveform. */
export const PEAKS_PER_SECOND = 200;

let ctx: AudioContext | null = null;
const buffers = new Map<Id, AudioBuffer>();
const pending = new Map<Id, Promise<AudioBuffer | null>>();
const peaks = new Map<Id, Float32Array>();
const listeners = new Set<() => void>();
let playing: AudioBufferSourceNode[] = [];

export function onAudioReady(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function audioCtx(): AudioContext | null {
  if (ctx) return ctx;
  try {
    ctx = new AudioContext();
  } catch {
    ctx = null;
  }
  return ctx;
}

async function dataUrlBytes(url: string): Promise<ArrayBuffer> {
  return (await fetch(url)).arrayBuffer();
}

/** Decoded buffer for an asset, or null while decoding (decode starts on first request). */
export function audioBuffer(asset: Asset | undefined): AudioBuffer | null {
  if (!asset?.dataUrl) return null;
  const b = buffers.get(asset.id);
  if (b) return b;
  if (!pending.has(asset.id)) {
    const c = audioCtx();
    if (!c) return null;
    const p = dataUrlBytes(asset.dataUrl)
      .then((bytes) => c.decodeAudioData(bytes))
      .then((buf) => {
        buffers.set(asset.id, buf);
        peaks.set(asset.id, computePeaks(buf));
        listeners.forEach((l) => l());
        return buf;
      })
      .catch((e) => {
        console.warn('[audio] could not decode', asset.name, e);
        return null;
      });
    pending.set(asset.id, p);
  }
  return null;
}

/** Max |sample| over all channels per 1/PEAKS_PER_SECOND s bucket. */
export function computePeaks(buf: { length: number; sampleRate: number; numberOfChannels: number; getChannelData(i: number): Float32Array }): Float32Array {
  const per = Math.max(1, Math.floor(buf.sampleRate / PEAKS_PER_SECOND));
  const n = Math.ceil(buf.length / per);
  const out = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let m = out[i];
      const end = Math.min(d.length, (i + 1) * per);
      for (let j = i * per; j < end; j++) {
        const v = Math.abs(d[j]);
        if (v > m) m = v;
      }
      out[i] = m;
    }
  }
  return out;
}

export function audioPeaks(doc: PDDocument, track: AudioTrack): Float32Array | null {
  const asset = doc.assets.find((a) => a.id === track.asset);
  audioBuffer(asset);
  return asset ? peaks.get(asset.id) ?? null : null;
}

export function stopAudio(): void {
  for (const s of playing) {
    try {
      s.stop();
    } catch {
      /* already stopped */
    }
  }
  playing = [];
}

/** Start every unmuted audio track from `frame`; `maxSeconds` limits the length (scrub). */
export function playAudioFrom(doc: PDDocument, frame: number, maxSeconds?: number): void {
  stopAudio();
  const c = audioCtx();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  const fps = doc.settings.fps;
  for (const t of audioTracks(doc)) {
    if (t.muted) continue;
    const buf = audioBuffer(doc.assets.find((a) => a.id === t.asset));
    if (!buf) continue;
    const at = (frame - t.offset) / fps;
    if (at >= buf.duration) continue;
    const src = c.createBufferSource();
    src.buffer = buf;
    const gain = c.createGain();
    gain.gain.value = t.volume ?? 1;
    src.connect(gain).connect(c.destination);
    const delay = at < 0 ? -at : 0;
    if (maxSeconds !== undefined && delay >= maxSeconds) continue;
    src.start(c.currentTime + delay, Math.max(0, at), maxSeconds !== undefined ? maxSeconds - delay : undefined);
    playing.push(src);
  }
}

/** A short slice of sound at a frame (scrubbing). */
export function scrubAudio(doc: PDDocument, frame: number): void {
  if (!audioTracks(doc).length) return;
  playAudioFrom(doc, frame, Math.max(0.06, 1 / doc.settings.fps));
}

const AUDIO_TYPES = /\.(wav|mp3|ogg|oga|flac|m4a)$/i;

/** Ask for a file and add it as an audio layer starting at frame 0. */
export function pickAndImportAudio(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'audio/wav,audio/mpeg,audio/ogg,.wav,.mp3,.ogg';
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) void importAudioFile(f);
  };
  input.click();
}

export async function importAudioFile(file: File): Promise<void> {
  if (!file.type.startsWith('audio/') && !AUDIO_TYPES.test(file.name)) throw new Error(`${file.name} is not an audio file`);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  const asset: Asset = { id: newId('snd'), name: file.name, mime: file.type || 'audio/mpeg', dataUrl };
  const track: AudioTrack = { id: newId('au'), name: file.name.replace(/\.[^.]+$/, ''), asset: asset.id, offset: 0, volume: 1 };
  docStore.execute(
    mutate(
      'Import audio',
      { ids: [SETTINGS_ID, asset.id], structural: true },
      (doc) => {
        doc.assets.push(asset);
        doc.settings.audio = [...audioTracks(doc), track];
      },
      (doc) => {
        doc.assets.splice(doc.assets.findIndex((a) => a.id === asset.id), 1);
        doc.settings.audio = audioTracks(doc).filter((t) => t.id !== track.id);
      },
    ),
  );
}

/** Change one audio track (undoable). */
export function updateAudioTrack(id: Id, patch: Partial<AudioTrack>, label = 'Edit audio layer'): void {
  const before = audioTracks(docStore.doc).map((t) => ({ ...t }));
  const after = before.map((t) => (t.id === id ? { ...t, ...patch } : t));
  docStore.execute(
    mutate(label, { ids: [SETTINGS_ID] }, (doc) => (doc.settings.audio = after.map((t) => ({ ...t }))), (doc) => (doc.settings.audio = before.map((t) => ({ ...t })))),
  );
}

export function removeAudioTrack(id: Id): void {
  const doc = docStore.doc;
  const before = audioTracks(doc).map((t) => ({ ...t }));
  const track = before.find((t) => t.id === id);
  if (!track) return;
  const assetIndex = doc.assets.findIndex((a) => a.id === track.asset);
  const asset = doc.assets[assetIndex];
  const shared = before.some((t) => t.id !== id && t.asset === track.asset);
  docStore.execute(
    mutate(
      'Delete audio layer',
      { ids: [SETTINGS_ID, track.asset], structural: true },
      (d) => {
        d.settings.audio = before.filter((t) => t.id !== id).map((t) => ({ ...t }));
        if (asset && !shared) d.assets.splice(d.assets.indexOf(asset), 1);
      },
      (d) => {
        d.settings.audio = before.map((t) => ({ ...t }));
        if (asset && !shared) d.assets.splice(assetIndex, 0, asset);
      },
    ),
  );
}
