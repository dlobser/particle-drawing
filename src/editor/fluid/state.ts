/** Editor state for the fluid effect (not document data). */
import { create } from 'zustand';
import type { Id } from '../../core';

export interface FluidUi {
  /** Fluid shown in the panel when none is selected. */
  active: Id | null;
  /** Run in progress. */
  run: { nodeId: Id; done: number; total: number; frame: number } | null;
  lastRun: { nodeId: Id; ms: number; bytes: number; backend: string } | null;
  error: string | null;
  /** Viewport overlay: domain, emitters (orange) and walls (red). */
  overlay: boolean;
  set(p: Partial<FluidUi>): void;
}

export const useFluidUi = create<FluidUi>()((set) => ({
  active: null,
  run: null,
  lastRun: null,
  error: null,
  overlay: true,
  set: (p) => set(p),
}));
