/**
 * UI state for stroke editing (point level, point selection, soft selection, resample session).
 * Stroke selection itself stays in the editor store (`useEditor().selection`) so every panel shares it.
 */
import { create } from 'zustand';
import type { Id, Stroke } from '../../core';
import type { Vec3 } from '../../curves/vec3';
import { defaultResampleParams, defaultSoftSelection, type ResampleOutcome, type ResampleParams, type SoftSelection } from './ops';

export type SelectLevel = 'stroke' | 'point';
export type TransformMode = 'move' | 'rotate' | 'scale' | 'universal';

export interface EditState {
  level: SelectLevel;
  /** Selected point indices per stroke id (point level). */
  points: Record<Id, number[]>;
  soft: SoftSelection;
  /** NURBS: drag points on the line and solve the CVs. */
  editPointMode: boolean;
  /** Show Bezier handles for selected anchors. */
  showHandles: boolean;
  transformMode: TransformMode;
  /** Pivot override in world space (null = selection centre). */
  pivot: Vec3 | null;
  /** Box (drag) or lasso selection. */
  marquee: 'box' | 'lasso';
  /** Resample preview session. */
  resample: { active: boolean; params: ResampleParams; results: Record<Id, ResampleOutcome>; originals: Record<Id, Stroke> };

  setLevel(l: SelectLevel): void;
  setPoints(p: Record<Id, number[]>): void;
  patch(p: Partial<EditState>): void;
}

export const useEditState = create<EditState>()((set) => ({
  level: 'stroke',
  points: {},
  soft: defaultSoftSelection(),
  editPointMode: false,
  showHandles: true,
  transformMode: 'move',
  pivot: null,
  marquee: 'box',
  resample: { active: false, params: defaultResampleParams(), results: {}, originals: {} },
  setLevel: (level) => set({ level }),
  setPoints: (points) => set({ points }),
  patch: (p) => set(p),
}));

export function selectedPointSet(id: Id): Set<number> {
  return new Set(useEditState.getState().points[id] ?? []);
}

export function totalSelectedPoints(): number {
  return Object.values(useEditState.getState().points).reduce((a, b) => a + b.length, 0);
}
