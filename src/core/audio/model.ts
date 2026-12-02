/**
 * Audio tracks and clips (spec "frames" > Audio on the timeline). Stored in `settings.audio`:
 *
 *   settings.audio = [{ id, name, volume, muted?, solo?, clips: [AudioClip], band?, signals?, lanes? }]
 *   AudioClip = { id, asset, start (timeline frame), in (s into the source), length (s), gain, fadeIn (s), fadeOut (s) }
 *
 * The sound files stay untouched in `doc.assets`; clips only point into them (non-destructive).
 * Older files have one sound per track (`{ asset, offset }` and no `clips`): `clipsOf` reads that
 * as a single clip covering the whole file, and the first edit converts the track to clips.
 * Track volume is keyable on the settings object at path `audioVolume.<trackId>` (stable when
 * tracks are reordered). All edit functions here are pure (return new arrays / objects).
 */
import { newId } from '../ids';
import type { Id, PDDocument } from '../types';

export interface AudioClip {
  id: Id;
  /** Sound asset in doc.assets. */
  asset: Id;
  /** Timeline frame where the clip starts. */
  start: number;
  /** Seconds into the source where the clip starts (slip). */
  in: number;
  /** Clip length in seconds. */
  length: number;
  /** Linear clip gain. */
  gain?: number;
  /** Fade lengths in seconds. */
  fadeIn?: number;
  fadeOut?: number;
  name?: string;
  [extra: string]: unknown;
}

export interface SignalSettings {
  /** Smoothing in frames (0 = instant). */
  attack: number;
  release: number;
  gain: number;
  /** 0..1: values below are cut, the rest rescaled to 0..1. */
  threshold: number;
}

export interface AudioTrackData {
  id: Id;
  name: string;
  volume: number;
  muted?: boolean;
  solo?: boolean;
  clips?: AudioClip[];
  /** Custom band in Hz for the "band" signal. */
  band?: [number, number];
  /** Per-signal smoothing / gain / threshold. */
  signals?: Partial<Record<string, Partial<SignalSettings>>>;
  /** Editor: show signal lanes under the track. */
  lanes?: boolean;
  /** Legacy single-sound track. */
  asset?: Id;
  offset?: number;
  [extra: string]: unknown;
}

export const MIN_CLIP_SECONDS = 0.01;

export function audioTrackList(doc: PDDocument): AudioTrackData[] {
  const a = doc.settings.audio;
  return Array.isArray(a) ? (a as AudioTrackData[]) : [];
}

export const volumePath = (trackId: Id) => `audioVolume.${trackId}`;

export const newClipTrack = (name: string): AudioTrackData => ({ id: newId('au'), name, volume: 1, clips: [] });

/** Clips of a track. Legacy tracks give one clip; `durationOf(asset)` sizes it (Infinity if unknown). */
export function clipsOf(track: AudioTrackData, durationOf?: (asset: Id) => number | undefined): AudioClip[] {
  if (Array.isArray(track.clips)) return track.clips;
  if (!track.asset) return [];
  const length = durationOf?.(track.asset) ?? Infinity;
  return [{ id: `${track.id}~0`, asset: track.asset, start: track.offset ?? 0, in: 0, length, gain: 1 }];
}

/** The track with explicit clips (legacy fields dropped). Needs durations for legacy tracks. */
export function normalizeTrack(track: AudioTrackData, durationOf: (asset: Id) => number | undefined): AudioTrackData {
  if (Array.isArray(track.clips)) return track;
  const { asset: _a, offset: _o, ...rest } = track;
  const clips = clipsOf(track, durationOf).map((c) => ({ ...c, length: Number.isFinite(c.length) ? c.length : 60 }));
  return { ...rest, clips };
}

export const clipFrames = (c: AudioClip, fps: number) => c.length * fps;
export const clipEnd = (c: AudioClip, fps: number) => c.start + c.length * fps;

/** Envelope gain of a clip at `s` seconds from the clip start (fades are linear). */
export function clipEnvelope(c: AudioClip, s: number): number {
  if (s < 0 || s > c.length) return 0;
  let g = c.gain ?? 1;
  const fi = Math.min(c.fadeIn ?? 0, c.length), fo = Math.min(c.fadeOut ?? 0, c.length);
  if (fi > 0 && s < fi) g *= s / fi;
  if (fo > 0 && s > c.length - fo) g *= (c.length - s) / fo;
  return g;
}

/** Snap a frame to the nearest candidate within `tolerance` frames, else to a whole frame. */
export function snapFrame(f: number, candidates: readonly number[], tolerance: number): number {
  let best = Math.round(f), bd = tolerance;
  for (const c of candidates) {
    const d = Math.abs(c - f);
    if (d <= bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/** Snap points for clip edges: markers, other clips' edges, the playhead, frame 0. */
export function snapCandidates(doc: PDDocument, exceptClip?: Id, extra: number[] = []): number[] {
  const fps = doc.settings.fps;
  const out = [0, ...extra];
  const markers = doc.settings.markers;
  if (Array.isArray(markers)) for (const m of markers as { frame: number }[]) if (typeof m.frame === 'number') out.push(m.frame);
  for (const t of audioTrackList(doc)) {
    for (const c of clipsOf(t)) {
      if (c.id === exceptClip || !Number.isFinite(c.length)) continue;
      out.push(c.start, clipEnd(c, fps));
    }
  }
  return out;
}

/** Move a clip so it starts at `start` (frames). */
export const moveClip = (c: AudioClip, start: number): AudioClip => ({ ...c, start });

/**
 * Trim one end to timeline frame `f`. Trimming the start moves `in` with it so the sound stays in
 * place; the clip never extends past the source (`sourceSeconds`) or shrinks below MIN_CLIP_SECONDS.
 */
export function trimClip(c: AudioClip, side: 'start' | 'end', f: number, fps: number, sourceSeconds = Infinity): AudioClip {
  if (side === 'end') {
    const maxLen = sourceSeconds - c.in;
    const length = Math.min(maxLen, Math.max(MIN_CLIP_SECONDS, (f - c.start) / fps));
    return { ...c, length, fadeOut: Math.min(c.fadeOut ?? 0, length) };
  }
  const end = c.start + c.length * fps;
  let ds = (f - c.start) / fps; // seconds moved (positive = shorter)
  ds = Math.max(-c.in, Math.min(c.length - MIN_CLIP_SECONDS, ds));
  const length = c.length - ds;
  return { ...c, start: end - length * fps, in: c.in + ds, length, fadeIn: Math.min(c.fadeIn ?? 0, length) };
}

/** Slip the sound inside the clip by `ds` seconds (clip position and length stay). */
export function slipClip(c: AudioClip, ds: number, sourceSeconds = Infinity): AudioClip {
  const maxIn = Math.max(0, sourceSeconds - c.length);
  return { ...c, in: Math.max(0, Math.min(maxIn, c.in + ds)) };
}

/** Split at timeline frame f: two clips, or null when f is not inside the clip. */
export function splitClip(c: AudioClip, f: number, fps: number): [AudioClip, AudioClip] | null {
  const s = (f - c.start) / fps;
  if (s <= MIN_CLIP_SECONDS || s >= c.length - MIN_CLIP_SECONDS) return null;
  const a: AudioClip = { ...c, length: s, fadeOut: 0 };
  const b: AudioClip = { ...c, id: newId('clip'), start: f, in: c.in + s, length: c.length - s, fadeIn: 0 };
  return [a, b];
}

/** Copy placed right after the original. */
export const duplicateClip = (c: AudioClip, fps: number): AudioClip => ({ ...c, id: newId('clip'), start: clipEnd(c, fps) });

export function setFade(c: AudioClip, side: 'in' | 'out', seconds: number): AudioClip {
  const other = side === 'in' ? c.fadeOut ?? 0 : c.fadeIn ?? 0;
  const v = Math.max(0, Math.min(c.length - other, seconds));
  return side === 'in' ? { ...c, fadeIn: v } : { ...c, fadeOut: v };
}

/** Tracks that sound: not muted, and soloed ones only when any track is soloed. */
export function audibleTracks(tracks: readonly AudioTrackData[]): AudioTrackData[] {
  const solo = tracks.some((t) => t.solo);
  return tracks.filter((t) => !t.muted && (!solo || t.solo));
}

/** Find a track by id, then by name (expressions refer by name in their display form). */
export function findAudioTrack(doc: PDDocument, idOrName: string): AudioTrackData | undefined {
  const list = audioTrackList(doc);
  return list.find((t) => t.id === idOrName) ?? list.find((t) => t.name === idOrName);
}
