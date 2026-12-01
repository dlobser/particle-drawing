/** Editor state for forces, fields and echoes (not document data). */
import { create } from 'zustand';
import type { Id } from '../../core';
import type { FieldBrushType } from '../../engine/forces/field';
import type { ForceKind } from '../../engine/forces/record';

export interface ForcesUi {
  /** Kind placed by the force tool / Add button. */
  addKind: ForceKind;
  /** Force waiting for "Bind To..." (next stroke click in the force tool binds it). */
  bindPick: Id | null;
  /** Show force shapes in the viewports. */
  showForces: boolean;
  /** Field display. */
  fieldDisplay: 'off' | 'arrows' | 'streamlines';
  /** Field painted / shown. */
  activeField: Id | null;
  brush: FieldBrushType;
  /** Field brush radius (units) and strength (0..1 per dab); both follow pen pressure. */
  brushRadius: number;
  brushStrength: number;
  brushValue: [number, number, number];
  set(p: Partial<ForcesUi>): void;
}

export const useForcesUi = create<ForcesUi>()((set) => ({
  addKind: 'gravity',
  bindPick: null,
  showForces: true,
  fieldDisplay: 'arrows',
  activeField: null,
  brush: 'comb',
  brushRadius: 60,
  brushStrength: 0.5,
  brushValue: [1, 0, 0],
  set: (p) => set(p),
}));
