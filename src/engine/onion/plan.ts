/**
 * Onion skin planning (pure). Decides which ghosts to show around a frame: for each step back and
 * ahead, which drawing of which layer, evaluated at which frame, with what opacity and tint.
 * Spec "frames" > Onion skin settings.
 */
import type { Drawing, Id, Layer, PDDocument } from '../../core/types';

export type OnionStepBy = 'drawings' | 'frames';
export type OnionScope = 'layer' | 'onion' | 'all';
export type OnionStyle = 'rendered' | 'line';

export interface OnionSettings {
  enabled: boolean;
  /** 0..10 steps back. */
  prev: number;
  /** 0..10 steps ahead. */
  next: number;
  /** Falloff: opacity of the first step, of the last step, and the curve shape (1 = even in log space). */
  startOpacity: number;
  endOpacity: number;
  shape: number;
  /** Per-step overrides (index 0 = first step). null = from the falloff curve. */
  prevOpacity: (number | null)[];
  nextOpacity: (number | null)[];
  /** Per-step on/off. Missing = on. */
  prevOn: boolean[];
  nextOn: boolean[];
  /** Tint colours (linear-ish RGB 0..1) and amount 0..1 (0 = real colours). */
  prevTint: [number, number, number];
  nextTint: [number, number, number];
  tintAmount: number;
  stepBy: OnionStepBy;
  scope: OnionScope;
  style: OnionStyle;
  placement: 'behind' | 'front';
}

export const MAX_ONION_STEPS = 10;

export function defaultOnionSettings(): OnionSettings {
  return {
    enabled: true,
    prev: 3,
    next: 0,
    startOpacity: 0.5,
    endOpacity: 0.125,
    shape: 1,
    prevOpacity: [],
    nextOpacity: [],
    prevOn: [],
    nextOn: [],
    prevTint: [0.9, 0.1, 0.1],
    nextTint: [0.1, 0.75, 0.2],
    tintAmount: 0.6,
    stepBy: 'drawings',
    scope: 'layer',
    style: 'rendered',
    placement: 'behind',
  };
}

/**
 * Falloff curve: opacity of step k (1-based) out of n. Interpolates start -> end in log space so the
 * default 50% / 12.5% over three steps gives 50, 25, 12.5 (spec). `shape` bends the curve.
 */
export function falloffOpacity(k: number, n: number, start: number, end: number, shape = 1): number {
  if (n <= 1 || k <= 1) return clamp01(start);
  const t = Math.pow((k - 1) / (n - 1), Math.max(0.05, shape));
  const s = Math.max(1e-4, start), e = Math.max(1e-4, end);
  return clamp01(Math.exp(Math.log(s) + (Math.log(e) - Math.log(s)) * t));
}

export function stepOpacity(o: OnionSettings, dir: -1 | 1, k: number): number {
  const n = dir < 0 ? o.prev : o.next;
  const override = (dir < 0 ? o.prevOpacity : o.nextOpacity)[k - 1];
  return override ?? falloffOpacity(k, n, o.startOpacity, o.endOpacity, o.shape);
}

export function stepEnabled(o: OnionSettings, dir: -1 | 1, k: number): boolean {
  return (dir < 0 ? o.prevOn : o.nextOn)[k - 1] !== false;
}

export interface GhostEntry {
  layerId: Id;
  /** Index of the layer in doc.layers (draw order). */
  layerIndex: number;
  drawingId: Id;
  /** Frame to evaluate the scene at (tracks), for this layer. */
  frame: number;
}

export interface GhostPlan {
  /** -k for steps back, +k ahead. */
  offset: number;
  opacity: number;
  tint: [number, number, number];
  tintAmount: number;
  entries: GhostEntry[];
  /** Stable description of the ghost content (cache key part). */
  key: string;
}

function clamp01(v: number) {
  return Math.min(1, Math.max(0, v));
}

const drawingAtF = (layer: Layer, f: number): Drawing | undefined =>
  layer.drawings.find((d) => f >= d.start && f < d.start + d.length);

/** The k-th drawing before (dir -1) or after (+1) the one shown at `frame`. */
function stepDrawing(layer: Layer, frame: number, dir: -1 | 1, k: number): Drawing | undefined {
  const sorted = [...layer.drawings].sort((a, b) => a.start - b.start);
  const cur = drawingAtF(layer, frame);
  if (dir < 0) {
    const limit = cur ? cur.start : frame + 1;
    const before = sorted.filter((d) => d.start < limit && d.strokes.length > 0);
    return before[before.length - k];
  }
  const after = sorted.filter((d) => d.start > frame && d !== cur && d.strokes.length > 0);
  return after[k - 1];
}

/** Layers the onion applies to. */
export function onionLayers(doc: PDDocument, o: OnionSettings, activeLayerId: Id | undefined): Layer[] {
  const visible = doc.layers.filter((l) => l.visible !== false);
  if (o.scope === 'all') return visible;
  if (o.scope === 'onion') return visible.filter((l) => l.onion !== false || l.id === activeLayerId);
  return visible.filter((l) => l.id === (activeLayerId ?? doc.layers[0]?.id));
}

/** Plan all ghosts around `frame`, farthest first (so nearer ghosts composite on top). */
export function planGhosts(doc: PDDocument, frame: number, o: OnionSettings, activeLayerId?: Id): GhostPlan[] {
  if (!o.enabled) return [];
  const layers = onionLayers(doc, o, activeLayerId);
  if (!layers.length) return [];
  const plans: GhostPlan[] = [];
  for (const dir of [-1, 1] as const) {
    const n = Math.min(MAX_ONION_STEPS, Math.max(0, Math.round(dir < 0 ? o.prev : o.next)));
    for (let k = n; k >= 1; k--) {
      if (!stepEnabled(o, dir, k)) continue;
      const opacity = stepOpacity(o, dir, k);
      if (opacity <= 0.001) continue;
      const entries: GhostEntry[] = [];
      for (const layer of layers) {
        const layerIndex = doc.layers.indexOf(layer);
        // Persistent layers (one long drawing animated with keys) always step by frames: motion arcs.
        const byFrames = o.stepBy === 'frames' || layer.persistent === true;
        if (byFrames) {
          const f = frame + dir * k;
          if (f < 0 || f >= doc.settings.frames) continue;
          const d = drawingAtF(layer, f);
          if (!d || !d.strokes.length) continue;
          const cur = drawingAtF(layer, frame);
          const animated = layer.persistent === true || doc.tracks.length > 0;
          if (d === cur && !animated) continue; // same drawing as now and nothing moves: no ghost
          entries.push({ layerId: layer.id, layerIndex, drawingId: d.id, frame: f });
        } else {
          const d = stepDrawing(layer, frame, dir, k);
          if (d) entries.push({ layerId: layer.id, layerIndex, drawingId: d.id, frame: d.start });
        }
      }
      if (!entries.length) continue;
      const tint = dir < 0 ? o.prevTint : o.nextTint;
      plans.push({
        offset: dir * k,
        opacity,
        tint,
        tintAmount: o.tintAmount,
        entries,
        key: `${o.style}|` + entries.map((e) => `${e.layerId}:${e.drawingId}@${e.frame}`).join(','),
      });
    }
  }
  // farthest first, previous and next interleaved by distance
  plans.sort((a, b) => Math.abs(b.offset) - Math.abs(a.offset));
  return plans;
}
