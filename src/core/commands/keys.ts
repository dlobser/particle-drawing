/** Keyframe commands: set or remove a key on the track for (target, path), creating the track if needed. */
import type { Keyframe } from '../../curves/keyframes';
import { newId } from '../ids';
import { markStructureChanged } from '../lookup';
import { clone } from '../path';
import type { Id, PDDocument, Track } from '../types';
import type { Command } from './command';

export function findTrack(doc: PDDocument, target: Id, path: string): Track | undefined {
  return doc.tracks.find((t) => t.target === target && t.path === path);
}

/** Insert or replace the key at time t. */
export function setKey(target: Id, path: string, t: number, v: Keyframe['v'], label = 'Set key'): Command {
  let created: Track | null = null;
  let before: Keyframe[] | null = null;
  return {
    label,
    do(doc) {
      let track = findTrack(doc, target, path);
      if (!track) {
        track = created ?? { id: newId('tr'), target, path, keys: [] };
        created = track;
        doc.tracks.push(track);
        markStructureChanged(doc);
        before = [];
      } else before = clone(track.keys);
      const keys = track.keys.filter((k) => Math.abs(k.t - t) > 1e-6);
      keys.push({ t, v: clone(v) });
      keys.sort((a, b) => a.t - b.t);
      track.keys = keys;
    },
    undo(doc) {
      const track = findTrack(doc, target, path);
      if (!track) return;
      if (created && before && before.length === 0) {
        doc.tracks.splice(doc.tracks.indexOf(track), 1);
        markStructureChanged(doc);
      } else if (before) track.keys = before;
    },
    touched: () => ({ ids: [target, ...(created ? [created.id] : [])], structural: !!created }),
  };
}

export function removeKey(target: Id, path: string, t: number, label = 'Remove key'): Command {
  let before: Keyframe[] | null = null;
  return {
    label,
    do(doc) {
      const track = findTrack(doc, target, path);
      if (!track) return;
      before = clone(track.keys);
      track.keys = track.keys.filter((k) => Math.abs(k.t - t) > 1e-6);
    },
    undo(doc) {
      const track = findTrack(doc, target, path);
      if (track && before) track.keys = before;
    },
    touched: () => ({ ids: [target] }),
  };
}
