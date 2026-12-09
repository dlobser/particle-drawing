/**
 * Editor preferences for the drawing tools (localStorage, not document data, so not undo steps):
 * eraser, shapes, pen filtering (stabiliser, pressure smoothing, calibration), colour B + recents,
 * touch/palm options, guides. Project data (swatches, reference) lives in `doc.settings`.
 */
import { create } from 'zustand';
import type { RGBA } from '../../core';
import type { Curve1D } from '../../curves/curve1d';
import type { EraserMode } from './erase';

export type StabiliserMode = 'off' | 'light' | 'heavy' | 'pullString';
export type ShapeKind = 'line' | 'arc' | 'ellipse' | 'rectangle';
export type PressurePreset = 'even' | 'taper' | 'taperEnd' | 'swell';

export interface DrawingPrefs {
  eraserMode: EraserMode;
  /** Eraser radius in screen px (CSS px; scaled by devicePixelRatio). */
  eraserSize: number;
  /** Soft mode: how much opacity is removed at the centre (0..1). */
  eraserStrength: number;
  /** Soft mode: fraction of the radius at full strength. */
  eraserHardness: number;
  /** Only erase strokes on the active layer. */
  eraserActiveLayer: boolean;

  shapeKind: ShapeKind;
  shapePressure: PressurePreset;
  /** Shift-free behaviour: draw shapes from the centre. */
  shapeFromCentre: boolean;

  stabiliser: StabiliserMode;
  /** Pull-string length in screen px. */
  stringLength: number;
  /** 0 = off .. 1 = very smooth. */
  pressureSmoothing: number;
  /** Global calibration curve raw pen pressure -> pressure (identity when null). */
  pressureCurve: Curve1D | null;
  /** Draw the predicted tip from getPredictedEvents(). */
  predictedTip: boolean;
  /** Fit curves at pen-up in a Web Worker. */
  fitInWorker: boolean;
  /** Sound while drawing (stroke sound on and the brush's Look has a sound style; editor/sound/drawingSound.ts). */
  drawingSound: boolean;

  /** Ignore touch while a pen is in range (and for a moment after). */
  palmRejection: boolean;
  /** Two-finger pan / zoom / rotate. */
  touchGestures: boolean;

  colorB: RGBA;
  recentColors: RGBA[];
  /** Eyedropper samples the rendered view or the picked stroke's stored base colour (Ctrl+click picks the stroke). */
  eyedropperSource: 'view' | 'stroke';

  guides: { grid: boolean; gridSize: number; safe: boolean; thirds: boolean };
}

const KEY = 'pd.drawing.v1';

const defaults = (): DrawingPrefs => ({
  eraserMode: 'whole',
  eraserSize: 16,
  eraserStrength: 0.5,
  eraserHardness: 0.4,
  eraserActiveLayer: true,
  shapeKind: 'line',
  shapePressure: 'taper',
  shapeFromCentre: false,
  stabiliser: 'off',
  stringLength: 30,
  pressureSmoothing: 0,
  pressureCurve: null,
  predictedTip: true,
  fitInWorker: true,
  drawingSound: true,
  palmRejection: true,
  touchGestures: true,
  colorB: [1, 1, 1, 1],
  recentColors: [],
  eyedropperSource: 'view',
  guides: { grid: false, gridSize: 100, safe: false, thirds: false },
});

function load(): DrawingPrefs {
  try {
    const s = localStorage.getItem(KEY);
    return { ...defaults(), ...(s ? (JSON.parse(s) as Partial<DrawingPrefs>) : {}) };
  } catch {
    return defaults();
  }
}

export interface DrawingState extends DrawingPrefs {
  set(patch: Partial<DrawingPrefs>): void;
}

export const useDrawing = create<DrawingState>()((set, get) => ({
  ...load(),
  set(patch) {
    set(patch);
    try {
      const prefs: Record<string, unknown> = { ...get() };
      delete prefs.set;
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      /* storage blocked: prefs stay in memory */
    }
  },
}));

export const drawingPrefs = () => useDrawing.getState();
