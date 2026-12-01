/**
 * Pen input filtering for the brush (spec "Pen capture, latency and stabilising"):
 *  - stabiliser: off, light / heavy (exponential follow, the stroke catches up to the pen at pen-up),
 *    pull-string (the tip trails the pen on a string of set length and only moves when it is taut)
 *  - pressure smoothing (separate setting), and the global pressure calibration curve (Preferences)
 * Pure classes + a small per-stroke singleton used by brush.tool.ts.
 */
import { type Curve1D, evaluateCurve1D } from '../../curves/curve1d';
import { drawingPrefs, type StabiliserMode } from './drawingState';

type P2 = [number, number];

export class Stabiliser {
  private tip: P2 | null = null;
  constructor(readonly mode: StabiliserMode, readonly stringLength = 30) {}

  /** Filtered position for a pen position, or null when the tip does not move (pull-string). */
  push(p: P2): P2 | null {
    if (!this.tip || this.mode === 'off') {
      this.tip = [p[0], p[1]];
      return [p[0], p[1]];
    }
    const t = this.tip;
    if (this.mode === 'pullString') {
      const dx = p[0] - t[0], dy = p[1] - t[1];
      const d = Math.hypot(dx, dy);
      if (d <= this.stringLength) return null;
      const k = (d - this.stringLength) / d;
      this.tip = [t[0] + dx * k, t[1] + dy * k];
      return [this.tip[0], this.tip[1]];
    }
    const a = this.mode === 'light' ? 0.35 : 0.1;
    this.tip = [t[0] + (p[0] - t[0]) * a, t[1] + (p[1] - t[1]) * a];
    return [this.tip[0], this.tip[1]];
  }

  /** Light/heavy end where the pen lifted (catch-up); pull-string ends at its tip. */
  get catchesUp(): boolean {
    return this.mode === 'light' || this.mode === 'heavy';
  }
}

/** Raw pen pressure through the calibration curve (identity when none). */
export function calibratePressure(curve: Curve1D | null | undefined, p: number): number {
  if (!curve || !curve.keys.length) return p;
  return Math.min(1, Math.max(0, evaluateCurve1D(curve, Math.min(1, Math.max(0, p)))));
}

/**
 * Calibration curve from a press-soft / press-hard test: the soft press maps to 0.25, the hard press
 * to 1 (anything harder stays 1), zero stays zero.
 */
export function calibrationFromTest(soft: number, hard: number): Curve1D {
  const s = Math.min(0.95, Math.max(0.01, soft));
  const h = Math.min(1, Math.max(s + 0.02, hard));
  const keys: Curve1D['keys'] = [[0, 0], [s, 0.25], [h, 1]];
  if (h < 1) keys.push([1, 1]);
  return { keys, interp: 'linear' };
}

export class PressureSmoother {
  private v: number | null = null;
  /** amount 0 = off .. 1 = very smooth. */
  constructor(readonly amount: number) {}
  push(p: number): number {
    if (this.v === null || this.amount <= 0) return (this.v = p);
    const a = 1 - Math.min(0.95, this.amount * 0.95);
    return (this.v = this.v + (p - this.v) * a);
  }
}

// ---------------------------------------------------------------------------- per-stroke state (brush tool)

let stab = new Stabiliser('off');
let smoother = new PressureSmoother(0);
let bypass = false;

export const penFilter = {
  begin(): void {
    const p = drawingPrefs();
    stab = new Stabiliser(p.stabiliser, p.stringLength * (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1));
    smoother = new PressureSmoother(p.pressureSmoothing);
    bypass = false;
  },
  position(px: P2): P2 | null {
    return bypass ? px : stab.push(px);
  },
  pressure(p: number, pointerType: string): number {
    const c = pointerType === 'pen' ? calibratePressure(drawingPrefs().pressureCurve, p) : p;
    return smoother.push(c);
  },
  /** Events to add at pen-up so a light/heavy stabilised stroke ends at the pen. */
  finishEvents(e: PointerEvent): PointerEvent[] {
    if (!stab.catchesUp) return [];
    bypass = true;
    return [e];
  },
};
