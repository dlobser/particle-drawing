/**
 * Animate On planning (spec "drawon" > The Animate On dialog). Pure: stroke facts + settings ->
 * keys on each stroke's reveal.head plus the static reveal settings to apply. No DOM, no store.
 */
import type { Curve1D } from '../../curves/curve1d';
import { evaluateCurve1D, fitCurve1D, resolveSlopes } from '../../curves/curve1d';
import type { Keyframe } from '../../curves/keyframes';
import { hash01, hashString } from '../../core/random';
import type { Id } from '../../core/types';

export type RevealMode = 'whole' | 'segment';
export type Timing = 'speed' | 'duration' | 'fit' | 'asDrawn';
export type Order = 'together' | 'sequence' | 'stagger';
export type Sequence = 'drawn' | 'outliner' | 'leftRight' | 'topBottom' | 'nearFar' | 'distance' | 'random';
export type Direction = 'forward' | 'reverse' | 'alternate' | 'fromCenter';
export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'custom';
export type StartAt = 'playhead' | 'rangeStart' | 'drawingStart';

export interface AnimateOnSettings {
  reveal: RevealMode;
  segLength: number;
  /** segLength in units instead of normalised length. */
  segUnits: boolean;
  timing: Timing;
  /** units per second */
  speed: number;
  /** frames per line */
  duration: number;
  /** fit range, frames */
  fitStart: number;
  fitEnd: number;
  order: Order;
  overlap: number;
  overlapUnit: 'frames' | 'percent';
  sequence: Sequence;
  /** For sequence 'distance' (world x, y). */
  point: [number, number];
  seed: number;
  direction: Direction;
  easing: Easing;
  customEase: Curve1D;
  start: StartAt;
  exit: 'none' | 'drawOff';
  hold: number;
  /** Head-to-tail shape; null = none. */
  shape: Curve1D | null;
  shapeLength: number;
  shapeTargets: string[];
}

export const DEFAULT_SETTINGS: AnimateOnSettings = {
  reveal: 'whole',
  segLength: 0.3,
  segUnits: false,
  timing: 'speed',
  speed: 1200,
  duration: 24,
  fitStart: 0,
  fitEnd: 48,
  order: 'sequence',
  overlap: 4,
  overlapUnit: 'frames',
  sequence: 'drawn',
  point: [0, 0],
  seed: 1,
  direction: 'forward',
  easing: 'easeInOut',
  customEase: { keys: [[0, 0, 0, 0], [0.7, 1.08, 0, 0], [1, 1, 0, 0]] },
  start: 'playhead',
  exit: 'none',
  hold: 12,
  shape: null,
  shapeLength: 0.3,
  shapeTargets: ['width'],
};

export interface StrokeFacts {
  id: Id;
  /** Arc length in units. */
  length: number;
  /** World-space centre. */
  center: [number, number, number];
  /** Index in document (drawn) order. */
  drawnIndex: number;
  /** Index in outliner order. */
  outlinerIndex: number;
  /** Distance to the camera. */
  depth: number;
  /** Frame the stroke's drawing starts. */
  drawingStart: number;
  /** Raw recording: arc-length fraction (0..1) and time in ms per pen sample, if any. */
  raw?: { u: number[]; ms: number[] };
}

export interface PlanContext {
  fps: number;
  playhead: number;
  rangeStart: number;
}

export interface PlannedStroke {
  id: Id;
  start: number;
  end: number;
  keys: Keyframe[];
  /** Static reveal fields to set on the stroke. */
  reveal: Record<string, unknown>;
}

export function orderStrokes(strokes: StrokeFacts[], s: AnimateOnSettings): StrokeFacts[] {
  const key = (f: StrokeFacts): number => {
    switch (s.sequence) {
      case 'outliner': return f.outlinerIndex;
      case 'leftRight': return f.center[0];
      case 'topBottom': return -f.center[1];
      case 'nearFar': return f.depth;
      case 'distance': return Math.hypot(f.center[0] - s.point[0], f.center[1] - s.point[1]);
      case 'random': return hash01(s.seed, hashString(f.id));
      default: return f.drawnIndex;
    }
  };
  return [...strokes].sort((a, b) => key(a) - key(b) || a.drawnIndex - b.drawnIndex);
}

function baseDuration(f: StrokeFacts, s: AnimateOnSettings, fps: number): number {
  if (s.timing === 'duration') return Math.max(1, s.duration);
  if (s.timing === 'asDrawn' && f.raw && f.raw.ms.length > 1) {
    return Math.max(1, ((f.raw.ms[f.raw.ms.length - 1] - f.raw.ms[0]) / 1000) * fps);
  }
  return Math.max(1, (f.length / Math.max(1e-6, s.speed)) * fps);
}

/** Head keys for one span [t0, t1] going from h0 to h1 with the chosen easing. */
function spanKeys(t0: number, t1: number, h0: number, h1: number, s: AnimateOnSettings, first: boolean): Keyframe[] {
  const ease = s.easing;
  if (ease === 'custom') {
    const slopes = resolveSlopes(s.customEase.keys);
    const n = Math.max(2, Math.min(48, Math.round(t1 - t0)));
    const out: Keyframe[] = [];
    for (let i = first ? 0 : 1; i <= n; i++) {
      const x = i / n;
      out.push({ t: t0 + (t1 - t0) * x, v: h0 + (h1 - h0) * evaluateCurve1D(s.customEase, x, slopes), in: 'linear', out: 'linear' });
    }
    return out;
  }
  const slowStart = ease === 'easeIn' || ease === 'easeInOut';
  const slowEnd = ease === 'easeOut' || ease === 'easeInOut';
  const a: Keyframe = { t: t0, v: h0, in: 'linear', out: slowStart ? 'flat' : 'linear' };
  const b: Keyframe = { t: t1, v: h1, in: slowEnd ? 'flat' : 'linear', out: 'linear' };
  if (slowStart || slowEnd) {
    a.weighted = b.weighted = true;
    a.outWeight = slowStart ? 0.5 : 1 / 3;
    b.inWeight = slowEnd ? 0.5 : 1 / 3;
  }
  return first ? [a, b] : [b];
}

/** As-drawn head keys: follow the recorded hand (time of each arc-length fraction), simplified. */
function asDrawnKeys(f: StrokeFacts, t0: number, fps: number, h1: number): Keyframe[] {
  const raw = f.raw!;
  const ts = raw.ms.map((ms) => t0 + ((ms - raw.ms[0]) / 1000) * fps);
  const hs = raw.u.map((u) => u * h1);
  // monotone in time
  const xs: number[] = [], ys: number[] = [];
  ts.forEach((t, i) => {
    if (!xs.length || t > xs[xs.length - 1] + 1e-6) {
      xs.push(t);
      ys.push(hs[i]);
    }
  });
  const fit = fitCurve1D(xs, ys, 0.004);
  return fit.keys.map(([t, v]) => ({ t, v, in: 'linear' as const, out: 'linear' as const }));
}

/** Plan keys for every stroke. Times are frames (fractional allowed). */
export function planAnimateOn(strokes: StrokeFacts[], s: AnimateOnSettings, ctx: PlanContext): PlannedStroke[] {
  const ordered = orderStrokes(strokes, s);
  const durs = ordered.map((f) => baseDuration(f, s, ctx.fps));

  // fit to range: scale durations so the whole sequence spans [fitStart, fitEnd]
  if (s.timing === 'fit') {
    const range = Math.max(1, s.fitEnd - s.fitStart);
    if (s.order === 'together') durs.fill(range);
    else {
      const lens = ordered.map((f) => Math.max(1e-6, f.length));
      const total = lens.reduce((a, b) => a + b, 0);
      if (s.order === 'sequence') lens.forEach((l, i) => (durs[i] = (range * l) / total));
      else {
        // stagger: start_i = sum_{j<i} (d_j - overlap_j); end of last = range
        const pct = s.overlapUnit === 'percent' ? Math.min(0.95, s.overlap / 100) : 0;
        const ov = s.overlapUnit === 'frames' ? s.overlap : 0;
        // d_i = k * l_i; span = sum_{i<n-1} (k l_i (1 - pct) - ov) + k l_{n-1}
        const n = lens.length;
        const sumHead = lens.slice(0, n - 1).reduce((a, b) => a + b, 0);
        const k = (range + ov * (n - 1)) / Math.max(1e-6, sumHead * (1 - pct) + lens[n - 1]);
        lens.forEach((l, i) => (durs[i] = Math.max(1, k * l)));
      }
    }
  }

  const base = (f: StrokeFacts) =>
    s.timing === 'fit' ? s.fitStart : s.start === 'rangeStart' ? ctx.rangeStart : s.start === 'drawingStart' ? f.drawingStart : ctx.playhead;

  // whole mode + draw off uses segment mode with segLength 1 (identical while drawing on; head 1 -> 2 draws off)
  const mode: RevealMode = s.reveal === 'whole' && s.exit === 'drawOff' ? 'segment' : s.reveal;
  const out: PlannedStroke[] = [];
  const cursor = new Map<number, number>(); // per base time: next start
  ordered.forEach((f, i) => {
    const b = base(f);
    const d = durs[i];
    let start: number;
    if (s.order === 'together') start = b;
    else {
      start = cursor.get(b) ?? b;
      const ov = s.order === 'stagger' ? (s.overlapUnit === 'percent' ? (d * s.overlap) / 100 : s.overlap) : 0;
      cursor.set(b, start + Math.max(0.5, d - ov));
    }
    const end = start + d;
    const segLen = s.reveal === 'whole' ? 1 : s.segUnits ? s.segLength / Math.max(1e-6, f.length) : s.segLength;
    const keys: Keyframe[] = s.timing === 'asDrawn' && f.raw && f.raw.u.length > 1
      ? asDrawnKeys(f, start, ctx.fps, 1)
      : spanKeys(start, end, 0, 1, s, true);
    let last = end;
    if (s.timing === 'asDrawn' && keys.length) last = keys[keys.length - 1].t;
    if (s.exit === 'drawOff') {
      const t0 = last + Math.max(0, s.hold);
      const t1 = t0 + Math.max(1, (last - start) * segLen);
      const span = spanKeys(t0, t1, 1, 1 + segLen, s, true);
      if (s.hold > 0) keys.push(...span);
      else {
        const lastKey = keys[keys.length - 1];
        const { out: o, outWeight, weighted } = span[0];
        Object.assign(lastKey, { out: o }, weighted ? { weighted, outWeight } : {});
        keys.push(...span.slice(1));
      }
      last = t1;
    }
    const dir = s.direction === 'alternate' ? (i % 2 ? 'reverse' : 'forward') : s.direction;
    const reveal: Record<string, unknown> = {
      mode,
      segLength: s.reveal === 'whole' ? 1 : s.segLength,
      absolute: s.reveal === 'segment' && s.segUnits,
      direction: dir,
    };
    if (s.shape) {
      reveal.shape = s.shape;
      reveal.shapeLength = s.shapeLength;
      reveal.shapeTargets = [...s.shapeTargets];
    }
    out.push({ id: f.id, start, end: last, keys, reveal });
  });
  return out;
}
