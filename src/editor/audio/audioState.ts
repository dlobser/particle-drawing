/** Audio tab UI state: selected clips, snapping, which tracks show their signal lanes. */
import { create } from 'zustand';
import type { Id } from '../../core';

export interface AudioUiState {
  selected: Set<Id>;
  snap: boolean;
  lanes: Record<Id, boolean>;
  select(ids: Iterable<Id>): void;
  set(patch: Partial<AudioUiState>): void;
}

export const useAudioUi = create<AudioUiState>()((set) => ({
  selected: new Set(),
  snap: true,
  lanes: {},
  select: (ids) => set({ selected: new Set(ids) }),
  set: (patch) => set(patch),
}));
