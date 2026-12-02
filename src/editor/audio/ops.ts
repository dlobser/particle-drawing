/**
 * Undoable audio edits: every change snapshots `settings.audio` (tracks + clips) before and after,
 * so undo restores exactly. Inside a gesture, edits with the same merge key become one undo step
 * (a clip drag). Clip maths is in core/audio/model.ts.
 */
import { SETTINGS_ID, type Command, type Id, type PDDocument } from '../../core';
import {
  audioTrackList, clipEnd, clipsOf, decodedSeconds, duplicateClip, newClipTrack, normalizeTrack, splitClip, type AudioClip, type AudioTrackData,
} from '../../core/audio';
import { addMarkerOp } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { useAudioUi } from './audioState';

class AudioEdit implements Command {
  private before: AudioTrackData[];
  private after: AudioTrackData[];
  constructor(readonly label: string, before: AudioTrackData[], after: AudioTrackData[], readonly mergeKey?: string) {
    this.before = structuredClone(before);
    this.after = structuredClone(after);
  }
  do(doc: PDDocument) {
    doc.settings.audio = structuredClone(this.after);
  }
  undo(doc: PDDocument) {
    doc.settings.audio = structuredClone(this.before);
  }
  touched() {
    return { ids: [SETTINGS_ID] };
  }
  merge(next: Command): boolean {
    if (!(next instanceof AudioEdit) || !this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = next.after;
    return true;
  }
}

/** Tracks with explicit clips (legacy single-sound tracks converted). */
export function currentTracks(doc: PDDocument = docStore.doc): AudioTrackData[] {
  return audioTrackList(doc).map((t) => normalizeTrack(structuredClone(t), decodedSeconds));
}

/** Apply `fn` to a copy of the tracks and execute it as one command. */
export function editAudio(label: string, fn: (tracks: AudioTrackData[]) => AudioTrackData[] | void, mergeKey?: string): void {
  const before = audioTrackList(docStore.doc);
  const work = currentTracks();
  const after = fn(work) ?? work;
  docStore.execute(new AudioEdit(label, before, after, mergeKey));
  requestRender();
}

export function findClip(tracks: AudioTrackData[], clipId: Id): { track: AudioTrackData; clip: AudioClip; index: number } | undefined {
  for (const track of tracks) {
    const index = (track.clips ?? []).findIndex((c) => c.id === clipId);
    if (index >= 0) return { track, clip: track.clips![index], index };
  }
  return undefined;
}

/** Replace a clip (by id) in place, optionally moving it to another track. */
export function replaceClip(tracks: AudioTrackData[], clip: AudioClip, toTrack?: Id): void {
  const hit = findClip(tracks, clip.id);
  if (!hit) return;
  if (toTrack && toTrack !== hit.track.id) {
    const dest = tracks.find((t) => t.id === toTrack);
    if (dest) {
      hit.track.clips!.splice(hit.index, 1);
      (dest.clips ??= []).push(clip);
      return;
    }
  }
  hit.track.clips![hit.index] = clip;
}

export function newTrackOp(): Id {
  const t = newClipTrack(`Audio ${audioTrackList(docStore.doc).length + 1}`);
  editAudio('New audio track', (ts) => [...ts, t]);
  return t.id;
}

/** Split the selected clips (or every clip under the playhead) at the playhead. */
export function splitAtPlayheadOp(): void {
  const f = useEditor.getState().frame;
  const sel = useAudioUi.getState().selected;
  const fps = docStore.doc.settings.fps;
  editAudio('Split clip', (ts) => {
    for (const t of ts) {
      const out: AudioClip[] = [];
      for (const c of t.clips ?? []) {
        const pick = sel.size ? sel.has(c.id) : f > c.start && f < clipEnd(c, fps);
        const parts = pick ? splitClip(c, f, fps) : null;
        if (parts) out.push(...parts);
        else out.push(c);
      }
      t.clips = out;
    }
  });
}

export function duplicateSelectedOp(): void {
  const sel = useAudioUi.getState().selected;
  if (!sel.size) return;
  const fps = docStore.doc.settings.fps;
  const ids: Id[] = [];
  editAudio('Duplicate clip', (ts) => {
    for (const t of ts) {
      for (const c of [...(t.clips ?? [])]) {
        if (!sel.has(c.id)) continue;
        const d = duplicateClip(c, fps);
        ids.push(d.id);
        t.clips!.push(d);
      }
    }
  });
  useAudioUi.getState().select(ids);
}

export function deleteSelectedClipsOp(): void {
  const sel = useAudioUi.getState().selected;
  if (!sel.size) return;
  editAudio('Delete clip', (ts) => {
    for (const t of ts) t.clips = (t.clips ?? []).filter((c) => !sel.has(c.id));
  });
  useAudioUi.getState().select([]);
}

export function patchClipOp(clipId: Id, patch: Partial<AudioClip>, label: string, phase?: 'start' | 'change' | 'end' | 'commit'): void {
  if (phase === 'start') docStore.beginGesture(label);
  if (phase === 'end') {
    docStore.endGesture();
    return;
  }
  editAudio(label, (ts) => {
    const hit = findClip(ts, clipId);
    if (hit) hit.track.clips![hit.index] = { ...hit.clip, ...patch };
  }, phase === 'change' ? `clip:${clipId}:${label}` : undefined);
}

export function patchTrackOp(trackId: Id, patch: Partial<AudioTrackData>, label: string): void {
  editAudio(label, (ts) => ts.map((t) => (t.id === trackId ? { ...t, ...patch } : t)));
}

/** Tap markers: drop a marker at the current frame (press in time with playback). */
export function tapMarkerOp(): void {
  const f = Math.round(useEditor.getState().frame);
  addMarkerOp('beat', f);
}

/** Clips of a track in the timeline (legacy tracks read as one clip). */
export const trackClips = (t: AudioTrackData) => clipsOf(t, decodedSeconds);
