/**
 * Clip lanes of the Frames tab (pure: no DOM, no store): where a comp layer's clips sit on the time axis,
 * what a pointer at x hits (body / either edge), the snap / no-overlap maths of move, trim and stretch drags,
 * where a comp dropped onto the timeline goes, and the small marks drawn on a clip bar. The Frames panel
 * (frames/FramesPanel.tsx) and editor/comps/clipLanes.ts paint and drive these; tested in lanes.test.ts.
 *
 * Times are parent frames (whole numbers while dragging). x = (frame - scrollX) * pxPerFrame, as frames/ruler.ts.
 */
import { clipEnd, clipReversed, isCompLayer, layerClips, nearestFreeStart, type Clip, type Id, type Layer, type PDDocument } from '../../core';
import type { TimeAxis } from '../frames/ruler';

const toX = (a: TimeAxis, f: number) => (f - a.scrollX) * a.pxPerFrame;

// ---------------------------------------------------------------- hit-testing

export type ClipZone = 'body' | 'start' | 'end';

export interface ClipHit {
  clip: Clip;
  zone: ClipZone;
}

/** Screen span of a clip bar (css px). */
export function clipBar(clip: Clip, a: TimeAxis): { x0: number; x1: number } {
  return { x0: toX(a, clip.start), x1: toX(a, clipEnd(clip)) };
}

/**
 * The clip under x on a comp layer row, and whether the pointer is on its start edge, end edge or body.
 * Edges win within `edgePx` (inside or just outside the bar); on a short bar the nearer edge wins and the
 * middle third stays body so a 1-frame clip can still be moved.
 */
export function hitClip(layer: Layer, x: number, a: TimeAxis, edgePx = 5): ClipHit | null {
  const clips = layerClips(layer);
  let best: ClipHit | null = null;
  let bestD = Infinity;
  for (const clip of clips) {
    const { x0, x1 } = clipBar(clip, a);
    if (x < x0 - edgePx || x > x1 + edgePx) continue;
    const w = x1 - x0;
    const edge = Math.min(edgePx, w / 3);
    const dStart = Math.abs(x - x0), dEnd = Math.abs(x - x1);
    let zone: ClipZone = 'body';
    if (dStart <= edge && dStart <= dEnd) zone = 'start';
    else if (dEnd <= edge) zone = 'end';
    else if (x < x0 || x > x1) continue;
    // touching clips: the edge nearest to the pointer decides, a tie goes to the bar the pointer is inside
    const d = zone === 'body' ? 0 : Math.min(dStart, dEnd) + (x < x0 || x > x1 ? 0.5 : 0);
    if (d < bestD) {
      best = { clip, zone };
      bestD = d;
    }
  }
  return best;
}

/** Clips of the given comp layers intersecting frames [from, to] (a box selection). */
export function clipsInRange(layers: Layer[], from: number, to: number): Clip[] {
  const lo = Math.min(from, to), hi = Math.max(from, to);
  const out: Clip[] = [];
  for (const l of layers) for (const c of layerClips(l)) if (c.start <= hi && clipEnd(c) > lo) out.push(c);
  return out;
}

// ---------------------------------------------------------------- snapping

/** Nearest candidate within `tol` frames, else the value rounded to a whole frame. */
export function snapTo(f: number, candidates: readonly number[], tol: number): { frame: number; snapped: boolean } {
  let best = Math.round(f), bd = tol, snapped = false;
  for (const c of candidates) {
    const d = Math.abs(c - f);
    if (d <= bd) {
      bd = d;
      best = c;
      snapped = true;
    }
  }
  return { frame: best, snapped };
}

/**
 * Snap points for clip edges in the open comp: frame 0 and the comp end, the playhead, markers, the edges
 * of every clip (except `except`) and every drawing start / end on drawing layers.
 */
export function clipSnapCandidates(doc: PDDocument, except: ReadonlySet<Id>, playhead: number): number[] {
  const out = new Set<number>([0, doc.settings.frames, playhead]);
  const markers = doc.settings.markers;
  if (Array.isArray(markers)) for (const m of markers as { frame?: unknown }[]) if (typeof m.frame === 'number') out.add(m.frame);
  for (const l of doc.layers) {
    for (const c of layerClips(l)) if (!except.has(c.id)) out.add(c.start).add(clipEnd(c));
    for (const d of l.drawings) out.add(d.start).add(d.start + d.length);
  }
  return [...out];
}

// ---------------------------------------------------------------- drags

/**
 * Where a dragged clip lands: start = original start + df, snapped at either end (start edge first, else the
 * end edge), then moved to the nearest free start on `target` so it never overlaps (undefined: no gap fits).
 */
export function moveTarget(target: Layer, clip: Clip, df: number, candidates: readonly number[], tol: number): number | undefined {
  const raw = clip.start + df;
  const s = snapTo(raw, candidates, tol);
  let start = s.frame;
  if (!s.snapped) {
    const e = snapTo(raw + clip.length, candidates, tol);
    if (e.snapped) start = e.frame - clip.length;
  }
  return nearestFreeStart(target, Math.round(start), clip.length, clip.id);
}

/**
 * A move of several clips by the same frame offset: the offset (snapped through the first clip) if every
 * clip lands free of the clips that do not move, else undefined. Clips on different layers move together.
 * `clips` hold the positions the drag started from; `layers` are the current layers.
 */
export function groupMoveOffset(layers: Layer[], clips: Clip[], df: number, candidates: readonly number[], tol: number): number | undefined {
  if (!clips.length) return 0;
  const lead = clips[0];
  const s = snapTo(lead.start + df, candidates, tol);
  let dt = s.frame - lead.start;
  if (!s.snapped) {
    const e = snapTo(clipEnd(lead) + df, candidates, tol);
    dt = e.snapped ? e.frame - clipEnd(lead) : Math.round(df);
  }
  const moving = new Set(clips.map((c) => c.id));
  for (const c of clips) {
    // `clips` may be snapshots taken when the drag began: the layer is found by id
    const layer = layers.find((l) => layerClips(l).some((o) => o.id === c.id));
    if (!layer) return undefined;
    const others = layerClips(layer).filter((o) => !moving.has(o.id));
    if (others.some((o) => c.start + dt < clipEnd(o) && o.start < clipEnd(c) + dt)) return undefined;
  }
  return dt;
}

/** Frame an edge drag puts a clip's start or end at (snapped; clamping happens in trimClip / stretchClip). */
export function edgeTarget(clip: Clip, edge: 'start' | 'end', df: number, candidates: readonly number[], tol: number): number {
  const from = edge === 'start' ? clip.start : clipEnd(clip);
  return snapTo(from + df, candidates, tol).frame;
}

/** New length of an Alt-drag on the end edge (time stretch), at least 1. */
export function stretchLength(clip: Clip, df: number, candidates: readonly number[], tol: number): number {
  return Math.max(1, edgeTarget(clip, 'end', df, candidates, tol) - clip.start);
}

// ---------------------------------------------------------------- dropping a comp onto the timeline

/** A row of the Frames tab, top first: a layer, or anything else (audio). */
export type DropRow = { layer?: Layer };

export type DropPlan =
  /** On an existing comp layer, at a free start. */
  | { kind: 'clip'; layerId: Id; start: number }
  /** A new comp layer above `aboveLayerId` (neither it nor `atBottom`: at the top of the stack). */
  | { kind: 'newLayer'; aboveLayerId?: Id; atBottom?: boolean; start: number };

/**
 * Where a comp of `length` frames dropped at row `rowIndex` (top first), `yInRow` px into the row of height
 * `rowH`, at frame `frame` goes:
 * - in the middle of a comp layer row: a clip on it at the nearest free start (a new comp layer above it when
 *   no gap is long enough);
 * - on a drawing layer row, or on the boundary between two rows (within `edgePx`): a new comp layer just above
 *   the layer below the pointer (the bottom edge of the lowest row: under every layer);
 * - below the rows (empty space): a new comp layer at the top of the stack.
 */
export function dropPlan(rows: DropRow[], rowIndex: number, yInRow: number, rowH: number, frame: number, length: number, edgePx = 4): DropPlan {
  const start = Math.max(0, Math.round(frame));
  const row = rows[rowIndex];
  if (!row?.layer) return { kind: 'newLayer', start };
  const layer = row.layer;
  const nearTop = yInRow < edgePx, nearBottom = yInRow > rowH - edgePx;
  if (isCompLayer(layer) && !nearTop && !nearBottom) {
    const free = nearestFreeStart(layer, start, length);
    return free !== undefined && free >= 0 ? { kind: 'clip', layerId: layer.id, start: free } : { kind: 'newLayer', aboveLayerId: layer.id, start };
  }
  if (nearTop) {
    // the boundary above this row: the new layer goes between this row's layer and the one displayed above it
    return { kind: 'newLayer', aboveLayerId: layer.id, start };
  }
  if (nearBottom) {
    const below = rows[rowIndex + 1]?.layer;
    // the bottom edge of the lowest layer row: a new layer under everything
    return below ? { kind: 'newLayer', aboveLayerId: below.id, start } : { kind: 'newLayer', atBottom: true, start };
  }
  return { kind: 'newLayer', aboveLayerId: layer.id, start };
}

// ---------------------------------------------------------------- clip marks

/**
 * Short marks drawn on a clip bar: speed when not 100 %, reversed, the loop mode, frozen, time remap and
 * "rendered" for 'render' mode. Empty for a plain clip.
 */
export function clipMarks(clip: Clip): string[] {
  const out: string[] = [];
  const pct = Math.round(Math.abs(clip.speed) * 1000) / 10;
  if (clip.freeze === true) out.push('freeze');
  else if (clip.remap === true) out.push('remap');
  else if (pct !== 100) out.push(`${pct}%`);
  if (clipReversed(clip) && clip.freeze !== true && clip.remap !== true) out.push('rev');
  if (clip.loop === 'loop') out.push('loop');
  else if (clip.loop === 'pingpong') out.push('ping-pong');
  else if (clip.loop === 'hold') out.push('hold');
  if (clip.mode === 'render') out.push('rendered');
  if (clip.visible === false) out.push('hidden');
  return out;
}

// ---------------------------------------------------------------- inner <-> parent time (opening a comp, going back)

/**
 * The parent frame where a clip shows inner frame `inner`, for linear clips (no freeze, remap or loop wrap):
 * the inverse of clipLinearTime; undefined when the clip never shows that frame that way (then keep the frame
 * the user came from).
 */
export function parentFrameFor(clip: Clip, inner: number): number | undefined {
  if (clip.freeze === true || clip.remap === true) return undefined;
  const s = Math.abs(clip.speed);
  if (!(s > 0)) return undefined;
  const k = (inner - clip.srcIn) / s;
  const local = clipReversed(clip) ? clip.length - 1 - k : k;
  const f = Math.round(clip.start + local);
  return f >= clip.start && f < clipEnd(clip) ? f : undefined;
}
