/**
 * Audio in the editor: sound files kept in doc.assets (inline data URL, never rewritten), tracks and
 * clips in settings.audio (core/audio/model.ts). Decodes each sound once (Web Audio) and registers
 * the samples with core (signals, mixdown, drivers); plays the clips in sync with the playhead
 * (clip gain, fades, keyed track volume, mute / solo), scrubs (a short slice per frame change) and
 * gives waveform peaks for the timeline rows.
 */
import { mutate, newId, SETTINGS_ID, type Asset, type Id, type PDDocument } from '../../core';
import {
  audibleTracks, audioTrackList, clipEnvelope, clipsOf, decodedSeconds, setDecodedAudio, trackVolumeAt, type AudioClip, type AudioTrackData,
} from '../../core/audio';
import { isStrokeSoundOn, soundStylesOf } from '../../core/sound/model';
import { docStore } from '../state/session';

export type AudioTrack = AudioTrackData;

export function audioTracks(doc: PDDocument): AudioTrack[] {
  return audioTrackList(doc);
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

export function audioCtx(): AudioContext | null {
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

function registerBuffer(id: Id, buf: AudioBuffer) {
  buffers.set(id, buf);
  peaks.set(id, computePeaks(buf));
  const channels: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
  setDecodedAudio(id, { sampleRate: buf.sampleRate, channels });
  listeners.forEach((l) => l());
}

/** Decode an asset (once); resolves with the buffer or null. */
export function decodeAsset(asset: Asset | undefined): Promise<AudioBuffer | null> {
  if (!asset?.dataUrl) return Promise.resolve(null);
  const b = buffers.get(asset.id);
  if (b) return Promise.resolve(b);
  let p = pending.get(asset.id);
  if (!p) {
    const c = audioCtx();
    if (!c) return Promise.resolve(null);
    p = dataUrlBytes(asset.dataUrl)
      .then((bytes) => c.decodeAudioData(bytes))
      .then((buf) => {
        registerBuffer(asset.id, buf);
        return buf;
      })
      .catch((e) => {
        console.warn('[audio] could not decode', asset.name, e);
        return null;
      });
    pending.set(asset.id, p);
  }
  return p;
}

/** Decoded buffer for an asset, or null while decoding (decode starts on first request). */
export function audioBuffer(asset: Asset | undefined): AudioBuffer | null {
  if (!asset) return null;
  const b = buffers.get(asset.id);
  if (b) return b;
  void decodeAsset(asset);
  return null;
}

/**
 * Start decoding every sound the tracks use (signals and drivers need the samples), and, while
 * stroke sound is on, the sounds sample-source sound styles read (mixdown, editor/sound/player.ts).
 */
export function decodeAllAudio(doc: PDDocument): void {
  for (const t of audioTrackList(doc)) for (const c of clipsOf(t)) audioBuffer(doc.assets.find((a) => a.id === c.asset));
  if (!isStrokeSoundOn(doc.settings)) return;
  for (const look of doc.looks) {
    if (!look.styles.some((st) => st.type === 'sound')) continue;
    for (const st of soundStylesOf(look)) if (st.source === 'sample' && st.asset) audioBuffer(doc.assets.find((a) => a.id === st.asset));
  }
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

/** Peaks of an asset (null while decoding). */
export function assetPeaks(doc: PDDocument, assetId: Id): Float32Array | null {
  const asset = doc.assets.find((a) => a.id === assetId);
  audioBuffer(asset);
  return asset ? peaks.get(asset.id) ?? null : null;
}

/** Peaks of a track's first sound (legacy single-sound rows). */
export function audioPeaks(doc: PDDocument, track: AudioTrack): Float32Array | null {
  const c = clipsOf(track)[0];
  return c ? assetPeaks(doc, c.asset) : null;
}

/**
 * Draw a track's clips as waveforms into a timeline row (Frames tab row and the Audio tab).
 * `axis`: scrollX = first visible frame, pxPerFrame.
 */
export function drawAudioTrackRow(
  g: CanvasRenderingContext2D, doc: PDDocument, track: AudioTrack, y: number, w: number, h: number,
  axis: { scrollX: number; pxPerFrame: number }, opt: { selected?: ReadonlySet<Id>; color?: string } = {},
): void {
  const fps = doc.settings.fps;
  const mid = y + h / 2;
  for (const clip of clipsOf(track, decodedSeconds)) {
    const len = Number.isFinite(clip.length) ? clip.length : 0;
    const x0 = (clip.start - axis.scrollX) * axis.pxPerFrame;
    const x1 = (clip.start + len * fps - axis.scrollX) * axis.pxPerFrame;
    if (x1 < 0 || x0 > w) continue;
    const sel = opt.selected?.has(clip.id);
    g.fillStyle = sel ? 'rgba(63,179,168,0.32)' : 'rgba(63,179,168,0.16)';
    g.fillRect(x0, y + 1, Math.max(1, x1 - x0), h - 2);
    const pk = assetPeaks(doc, clip.asset);
    g.fillStyle = track.muted ? 'rgba(160,160,160,0.5)' : opt.color ?? '#3fb3a8';
    if (pk) {
      const a = Math.max(0, Math.floor(x0)), b = Math.min(w, Math.ceil(x1));
      for (let x = a; x < b; x++) {
        const s0 = (x - x0) / axis.pxPerFrame / fps, s1 = (x + 1 - x0) / axis.pxPerFrame / fps;
        const b0 = Math.floor((clip.in + s0) * PEAKS_PER_SECOND), b1 = Math.max(b0 + 1, Math.ceil((clip.in + s1) * PEAKS_PER_SECOND));
        let m = 0;
        for (let k = b0; k < Math.min(pk.length, b1); k++) m = Math.max(m, pk[k]);
        const env = clipEnvelope(clip, (s0 + s1) / 2);
        const hh = Math.max(0.5, Math.min(1, m * env) * (h / 2 - 3));
        g.fillRect(x, mid - hh, 1, hh * 2);
      }
    } else {
      g.fillText('decoding…', Math.max(4, x0 + 4), mid + 3);
    }
    // fades
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.beginPath();
    const fi = (clip.fadeIn ?? 0) * fps * axis.pxPerFrame, fo = (clip.fadeOut ?? 0) * fps * axis.pxPerFrame;
    if (fi > 0) {
      g.moveTo(x0, y + h - 2);
      g.lineTo(x0 + fi, y + 2);
    }
    if (fo > 0) {
      g.moveTo(x1 - fo, y + 2);
      g.lineTo(x1, y + h - 2);
    }
    g.stroke();
    g.strokeStyle = sel ? '#ffd060' : 'rgba(63,179,168,0.8)';
    g.strokeRect(x0 + 0.5, y + 1.5, Math.max(1, x1 - x0 - 1), h - 3);
  }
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

/** Gain automation for one clip from `at` seconds into the clip: envelope x keyed track volume. */
function scheduleGain(gain: GainNode, c: AudioContext, doc: PDDocument, track: AudioTrack, clip: AudioClip, at: number, delay: number, span: number) {
  const fps = doc.settings.fps;
  const keyed = doc.tracks.some((t) => t.target === SETTINGS_ID && t.path === `audioVolume.${track.id}` && t.keys.length);
  const t0 = c.currentTime + delay;
  const steps = Math.min(4000, Math.ceil(span * (keyed || clip.fadeIn || clip.fadeOut ? fps : 0)));
  const g = (s: number) => clipEnvelope(clip, s) * trackVolumeAt(doc, track, clip.start + s * fps);
  gain.gain.setValueAtTime(g(Math.max(0, at)), t0);
  for (let i = 1; i <= steps; i++) {
    const dt = (i * span) / steps;
    gain.gain.linearRampToValueAtTime(g(Math.max(0, at) + dt), t0 + dt);
  }
}

/** Start every audible clip from `frame`; `maxSeconds` limits the length (scrub). */
export function playAudioFrom(doc: PDDocument, frame: number, maxSeconds?: number): void {
  stopAudio();
  const c = audioCtx();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  const fps = doc.settings.fps;
  for (const t of audibleTracks(audioTrackList(doc))) {
    for (const clip of clipsOf(t, decodedSeconds)) {
      const buf = audioBuffer(doc.assets.find((a) => a.id === clip.asset));
      if (!buf) continue;
      const len = Math.min(Number.isFinite(clip.length) ? clip.length : buf.duration, buf.duration - clip.in);
      const at = (frame - clip.start) / fps; // seconds into the clip
      if (at >= len) continue;
      const delay = at < 0 ? -at : 0;
      if (maxSeconds !== undefined && delay >= maxSeconds) continue;
      const dur = Math.min(len - Math.max(0, at), maxSeconds !== undefined ? maxSeconds - delay : Infinity);
      if (!(dur > 0)) continue;
      const src = c.createBufferSource();
      src.buffer = buf;
      const gain = c.createGain();
      scheduleGain(gain, c, doc, t, clip, at, delay, Math.min(dur, 600));
      src.connect(gain).connect(c.destination);
      src.start(c.currentTime + delay, clip.in + Math.max(0, at), dur);
      playing.push(src);
    }
  }
}

/** A short slice of sound at a frame (scrubbing). */
export function scrubAudio(doc: PDDocument, frame: number): void {
  if (!audioTrackList(doc).length) return;
  playAudioFrom(doc, frame, Math.max(0.06, 1 / doc.settings.fps));
}

const AUDIO_TYPES = /\.(wav|mp3|ogg|oga|flac|m4a)$/i;
export const isAudioFile = (f: File) => f.type.startsWith('audio/') || AUDIO_TYPES.test(f.name);

/** Ask for a file and add it as a new audio track starting at frame 0. */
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

/**
 * Import a sound: the file becomes an asset (kept as is) and a clip of its full length, on
 * `opt.track` (an existing track) or a new track, starting at `opt.start` (frame, default 0).
 */
export async function importAudioFile(file: File, opt: { track?: Id; start?: number } = {}): Promise<Id> {
  if (!isAudioFile(file)) throw new Error(`${file.name} is not an audio file`);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  const asset: Asset = { id: newId('snd'), name: file.name, mime: file.type || 'audio/mpeg', dataUrl };
  const buf = await decodeAsset(asset);
  const clip: AudioClip = { id: newId('clip'), asset: asset.id, start: Math.max(0, Math.round(opt.start ?? 0)), in: 0, length: buf?.duration ?? 10, gain: 1, name: file.name.replace(/\.[^.]+$/, '') };
  const before = audioTrackList(docStore.doc).map((t) => structuredClone(t));
  const existing = opt.track ? before.find((t) => t.id === opt.track) : undefined;
  const after = existing
    ? before.map((t) => (t.id === existing.id ? { ...t, clips: [...clipsOf(t, decodedSeconds), clip] } : t))
    : [...before, { id: newId('au'), name: clip.name ?? 'Audio', volume: 1, clips: [clip] } as AudioTrack];
  docStore.execute(
    mutate(
      'Import audio',
      { ids: [SETTINGS_ID, asset.id], structural: true },
      (doc) => {
        doc.assets.push(asset);
        doc.settings.audio = structuredClone(after);
      },
      (doc) => {
        doc.assets.splice(doc.assets.findIndex((a) => a.id === asset.id), 1);
        doc.settings.audio = structuredClone(before);
      },
    ),
  );
  return clip.id;
}

/** Change one audio track (undoable). */
export function updateAudioTrack(id: Id, patch: Partial<AudioTrack>, label = 'Edit audio layer'): void {
  const before = audioTracks(docStore.doc).map((t) => structuredClone(t));
  const after = before.map((t) => (t.id === id ? { ...t, ...patch } : t));
  docStore.execute(
    mutate(label, { ids: [SETTINGS_ID] }, (doc) => (doc.settings.audio = structuredClone(after)), (doc) => (doc.settings.audio = structuredClone(before))),
  );
}

/** Remove a track; sounds no other clip uses are removed from the assets too (undo restores). */
export function removeAudioTrack(id: Id): void {
  const doc = docStore.doc;
  const before = audioTracks(doc).map((t) => structuredClone(t));
  const track = before.find((t) => t.id === id);
  if (!track) return;
  const others = new Set(before.filter((t) => t.id !== id).flatMap((t) => clipsOf(t).map((c) => c.asset)));
  const drop = [...new Set(clipsOf(track).map((c) => c.asset))].filter((a) => !others.has(a));
  const removed = drop.map((a) => ({ index: doc.assets.findIndex((x) => x.id === a), asset: doc.assets.find((x) => x.id === a)! })).filter((r) => r.asset);
  docStore.execute(
    mutate(
      'Delete audio track',
      { ids: [SETTINGS_ID, ...drop], structural: true },
      (d) => {
        d.settings.audio = before.filter((t) => t.id !== id).map((t) => structuredClone(t));
        for (const r of removed) d.assets.splice(d.assets.indexOf(r.asset), 1);
      },
      (d) => {
        d.settings.audio = before.map((t) => structuredClone(t));
        for (const r of [...removed].sort((a, b) => a.index - b.index)) d.assets.splice(r.index, 0, r.asset);
      },
    ),
  );
}
