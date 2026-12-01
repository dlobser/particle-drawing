/** UI state of the keying workflow, dope sheet and curve view (selection shared by both views). */
import { create } from 'zustand';
import type { Id } from '../../core';
import type { Keyframe } from '../../curves/keyframes';
import type { KeyClip } from './ops';

export interface KeysState {
  /** Selected key ids (shared by dope sheet and curve view). */
  selected: Set<string>;
  /** Objects kept in the dope sheet regardless of selection. */
  pinned: Id[];
  /** Collapsed row ids. */
  collapsed: Set<string>;
  /** Track ids shown in the curve view (empty = every visible track). */
  curveTracks: string[];
  autoKey: boolean;
  /** Auto key also creates tracks for properties that are not animated yet. */
  autoKeyAll: boolean;
  snap: boolean;
  ripple: boolean;
  filter: string;
  onlyKeyed: boolean;
  /** Only the selection (and pinned objects); otherwise every animated object is listed too. */
  onlySelected: boolean;
  /** Edited-but-not-keyed values: `${target}|${path}` -> value. Cleared on frame change. */
  pending: Map<string, unknown>;
  clip: KeyClip | null;
  /** Curve view buffer curves: track id -> snapshot of keys. */
  buffer: Map<string, Keyframe[]>;
  normalized: boolean;
  speedOverlay: boolean;
  /** Markers (frames) used for snapping. */
  markers: number[];
  set(p: Partial<KeysState>): void;
  select(ids: Iterable<string>, mode?: 'replace' | 'add' | 'toggle' | 'remove'): void;
}

export const useKeys = create<KeysState>()((set, get) => ({
  selected: new Set(),
  pinned: [],
  collapsed: new Set(),
  curveTracks: [],
  autoKey: false,
  autoKeyAll: false,
  snap: true,
  ripple: false,
  filter: '',
  onlyKeyed: false,
  onlySelected: true,
  pending: new Map(),
  clip: null,
  buffer: new Map(),
  normalized: false,
  speedOverlay: false,
  markers: [],
  set: (p) => set(p),
  select(ids, mode = 'replace') {
    const cur = mode === 'replace' ? new Set<string>() : new Set(get().selected);
    for (const id of ids) {
      if (mode === 'remove') cur.delete(id);
      else if (mode === 'toggle') cur.has(id) ? cur.delete(id) : cur.add(id);
      else cur.add(id);
    }
    set({ selected: cur });
  },
}));

export const pendingKey = (target: Id, path: string) => `${target}|${path}`;
