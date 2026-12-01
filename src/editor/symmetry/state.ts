/** Live symmetry: a toggle and the stack every new stroke gets while it is on (persisted per browser). */
import { create } from 'zustand';
import type { SymmetryEffect } from '../../engine/modifiers/symmetry.mod';
import { defaultSymmetrizeOptions, type SymmetrizeOptions } from './symOps';

export interface SymmetryUiState {
  live: boolean;
  stack: SymmetryEffect[];
  /** Effect + options used by the Symmetrize command. */
  symmetrize: { effect: SymmetryEffect; options: SymmetrizeOptions };
  set(p: Partial<Omit<SymmetryUiState, 'set'>>): void;
}

const KEY = 'pd.symmetry.v1';

function load(): Partial<SymmetryUiState> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SymmetryUiState>;
  } catch {
    return {};
  }
}

const saved = typeof localStorage !== 'undefined' ? load() : {};

export const useSymmetryUi = create<SymmetryUiState>()((set, get) => ({
  live: saved.live ?? false,
  stack: saved.stack ?? [{ type: 'mirror', across: 'x' }],
  symmetrize: saved.symmetrize ?? { effect: { type: 'mirror', across: 'x' }, options: defaultSymmetrizeOptions() },
  set(p) {
    set(p);
    const { live, stack, symmetrize } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ live, stack, symmetrize }));
    } catch {
      /* ignore */
    }
  },
}));
