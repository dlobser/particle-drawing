/**
 * Timeline model operations (pure: no DOM, no store). Each function mutates a Layer (and the
 * document's stroke list when strokes are cloned or dropped). Wrap calls in timelineCommand() so
 * they are undoable.
 *
 * Model (spec "frames"): a layer holds drawings { start, length, strokes[] }, sorted and never
 * overlapping. A drawing is shown for start <= f < start + length. Gaps are blank frames.
 * "Ripple" edits push or pull every later drawing on the same layer, like TVPaint exposure edits.
 */
import { isCompLayer, layerClips, newId, newSeed, type Drawing, type Id, type Layer, type PDDocument, type Stroke, type Track } from '../../core';

export const end = (d: Drawing) => d.start + d.length;

export function sortDrawings(layer: Layer): void {
  layer.drawings.sort((a, b) => a.start - b.start);
}

export function drawingIndexAt(layer: Layer, frame: number): number {
  return layer.drawings.findIndex((d) => frame >= d.start && frame < end(d));
}

export function drawingAtFrame(layer: Layer, frame: number): Drawing | undefined {
  const i = drawingIndexAt(layer, frame);
  return i >= 0 ? layer.drawings[i] : undefined;
}

export function isPersistent(layer: Layer): boolean {
  return layer.persistent === true;
}

/** Shift every drawing that starts at or after `at` by `delta` frames. */
export function shiftFrom(layer: Layer, at: number, delta: number, except?: Drawing): void {
  if (!delta) return;
  for (const d of layer.drawings) if (d !== except && d.start >= at) d.start += delta;
}

/** Start frame of the drawing before the one shown at `frame` (or before `frame` in a gap). */
export function prevDrawingStart(layer: Layer, frame: number): number | undefined {
  const cur = drawingAtFrame(layer, frame);
  const limit = cur ? cur.start : frame;
  let best: number | undefined;
  for (const d of layer.drawings) if (d.start < limit && (best === undefined || d.start > best)) best = d.start;
  return best;
}

export function nextDrawingStart(layer: Layer, frame: number): number | undefined {
  let best: number | undefined;
  for (const d of layer.drawings) if (d.start > frame && (best === undefined || d.start < best)) best = d.start;
  return best;
}

/** Frames where any drawing starts (sorted, unique) across layers. */
export function drawingStarts(layers: Layer[]): number[] {
  const s = new Set<number>();
  for (const l of layers) for (const d of l.drawings) s.add(d.start);
  return [...s].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- strokes

/**
 * Give copied strokes the keys of their sources: every track in `tracks` whose target is a key of `map`
 * (source id -> copy id) is copied onto the copy, its keys moved by `dt` frames (transform keys, shape
 * keys, keyed properties travel with a copied drawing).
 */
export function cloneTracks(doc: PDDocument, tracks: Track[], map: Map<Id, Id>, dt = 0): void {
  for (const tr of tracks) {
    const target = map.get(tr.target);
    if (!target) continue;
    const c = JSON.parse(JSON.stringify(tr)) as Track;
    c.id = newId('tr');
    c.target = target;
    for (const k of c.keys) {
      k.t += dt;
      if (k.id) k.id = newId('ky');
    }
    doc.tracks.push(c);
  }
}

/** Deep-copy strokes into the document with new ids and seeds, with their keys moved by `dt` frames. Returns the new ids. */
export function cloneStrokes(doc: PDDocument, ids: Id[], dt = 0): Id[] {
  const out: Id[] = [];
  const map = new Map<Id, Id>();
  for (const id of ids) {
    const s = doc.strokes.find((x) => x.id === id);
    if (!s) continue;
    const c = JSON.parse(JSON.stringify(s)) as Stroke;
    c.id = newId('k');
    c.seed = newSeed();
    doc.strokes.push(c);
    out.push(c.id);
    map.set(id, c.id);
  }
  cloneTracks(doc, [...doc.tracks], map, dt);
  return out;
}

/** Remove strokes from doc.strokes unless another drawing still lists them. */
export function dropStrokes(doc: PDDocument, ids: Id[]): void {
  if (!ids.length) return;
  const used = new Set<Id>();
  for (const l of doc.layers) for (const d of l.drawings) for (const s of d.strokes) used.add(s);
  const drop = new Set(ids.filter((id) => !used.has(id)));
  for (let i = doc.strokes.length - 1; i >= 0; i--) if (drop.has(doc.strokes[i].id)) doc.strokes.splice(i, 1);
}

function removeDrawing(doc: PDDocument, layer: Layer, d: Drawing): void {
  const i = layer.drawings.indexOf(d);
  if (i >= 0) layer.drawings.splice(i, 1);
  dropStrokes(doc, d.strokes);
}

// ---------------------------------------------------------------- drawings

export type DrawOnHeld = 'new' | 'add';

/**
 * The drawing a new stroke at `frame` goes into, creating or splitting one as needed:
 *  - a drawing starts at `frame`: use it;
 *  - `frame` is inside a hold: with mode "new" the hold is cut here and a new drawing takes the rest
 *    of it (TVPaint/Grease Pencil auto-key feel); with "add" (or on a persistent layer) the held drawing
 *    is drawn on;
 *  - an empty frame: a new drawing with an exposure of one frame (TVPaint); with `autoHold` it holds
 *    until the next drawing (or the end of the project) instead.
 */
export function ensureDrawingAt(layer: Layer, frame: number, projectFrames: number, mode: DrawOnHeld = 'new', autoHold = false): Drawing {
  const cur = drawingAtFrame(layer, frame);
  if (cur) {
    if (cur.start === frame || mode === 'add' || isPersistent(layer)) return cur;
    const d: Drawing = { id: newId('d'), start: frame, length: end(cur) - frame, strokes: [] };
    cur.length = frame - cur.start;
    layer.drawings.splice(layer.drawings.indexOf(cur) + 1, 0, d);
    return d;
  }
  const next = nextDrawingStart(layer, frame);
  const stop = autoHold ? (next ?? Math.max(projectFrames, frame + 1)) : frame + 1;
  const d: Drawing = { id: newId('d'), start: frame, length: Math.max(1, stop - frame), strokes: [] };
  layer.drawings.push(d);
  sortDrawings(layer);
  return d;
}

/**
 * New (empty) drawing command. Inside a hold: the hold is cut and the new drawing takes the rest.
 * On a drawing's first frame: a one-frame drawing is inserted after that drawing's hold, pushing later
 * drawings. On an empty frame: one frame long (until the next drawing with `autoHold`). Returns the new drawing.
 */
export function newDrawing(layer: Layer, frame: number, projectFrames: number, autoHold = false): Drawing {
  const cur = drawingAtFrame(layer, frame);
  if (cur && cur.start === frame) {
    const at = end(cur);
    shiftFrom(layer, at, 1);
    const d: Drawing = { id: newId('d'), start: at, length: 1, strokes: [] };
    layer.drawings.splice(layer.drawings.indexOf(cur) + 1, 0, d);
    return d;
  }
  return ensureDrawingAt(layer, frame, projectFrames, 'new', autoHold);
}

/** What a layer shows at a frame, for the timeline: a drawing's first frame, a held frame, nothing, or pre/post behaviour. */
export type CellState = 'start' | 'held' | 'empty' | 'pre' | 'post';

export function cellState(layer: Layer, frame: number): CellState {
  const d = drawingAtFrame(layer, frame);
  if (d) return d.start === frame ? 'start' : 'held';
  if (!layer.drawings.length) return 'empty';
  const first = Math.min(...layer.drawings.map((x) => x.start));
  const last = Math.max(...layer.drawings.map(end));
  if (frame < first) return (layer.preBehavior ?? 'none') !== 'none' ? 'pre' : 'empty';
  if (frame >= last) return (layer.postBehavior ?? 'none') !== 'none' ? 'post' : 'empty';
  return 'empty';
}

/** Insert a copy of a drawing (strokes cloned) right after it, pushing later drawings. */
export function duplicateDrawing(doc: PDDocument, layer: Layer, d: Drawing): Drawing {
  const at = end(d);
  shiftFrom(layer, at, d.length);
  const copy: Drawing = { ...JSON.parse(JSON.stringify(d)), id: newId('d'), start: at, strokes: cloneStrokes(doc, d.strokes, at - d.start) };
  layer.drawings.splice(layer.drawings.indexOf(d) + 1, 0, copy);
  return copy;
}

/**
 * Blank frame at `frame`. On a drawing's first frame: a one-frame blank is inserted and the rest is
 * pushed one frame later. Inside a hold: the hold ends here and the blank lasts the rest of it.
 */
export function blankFrame(layer: Layer, frame: number): Drawing | undefined {
  const cur = drawingAtFrame(layer, frame);
  if (!cur) return undefined;
  if (cur.start === frame) {
    shiftFrom(layer, frame, 1);
    const d: Drawing = { id: newId('d'), start: frame, length: 1, strokes: [] };
    layer.drawings.splice(layer.drawings.indexOf(cur), 0, d);
    return d;
  }
  const d: Drawing = { id: newId('d'), start: frame, length: end(cur) - frame, strokes: [] };
  cur.length = frame - cur.start;
  layer.drawings.splice(layer.drawings.indexOf(cur) + 1, 0, d);
  return d;
}

/** Delete drawings (and their strokes). With ripple, later drawings close the gap. */
export function deleteDrawings(doc: PDDocument, layer: Layer, ids: Set<Id>, ripple: boolean): void {
  const victims = layer.drawings.filter((d) => ids.has(d.id)).sort((a, b) => b.start - a.start);
  for (const d of victims) {
    removeDrawing(doc, layer, d);
    if (ripple) shiftFrom(layer, end(d), -d.length);
  }
}

/** Change how long a drawing is held. Later drawings move with it (ripple). Minimum 1 frame. */
export function setHold(layer: Layer, d: Drawing, length: number): void {
  const len = Math.max(1, Math.round(length));
  const delta = len - d.length;
  if (!delta) return;
  shiftFrom(layer, end(d), delta, d);
  d.length = len;
}

/**
 * Put a drawing on a layer at its start, overwriting what is there: drawings fully covered are
 * removed (with their strokes), partly covered ones are trimmed.
 */
export function placeDrawing(doc: PDDocument, layer: Layer, d: Drawing): void {
  const s = d.start, e = end(d);
  for (const o of [...layer.drawings]) {
    if (o === d) continue;
    const os = o.start, oe = end(o);
    if (oe <= s || os >= e) continue;
    if (os >= s && oe <= e) removeDrawing(doc, layer, o);
    else if (os < s) o.length = s - os;
    else {
      o.start = e;
      o.length = oe - e;
    }
  }
  if (!layer.drawings.includes(d)) layer.drawings.push(d);
  sortDrawings(layer);
}

/** Move drawings in time by dt frames (overwrite semantics at the destination). */
export function moveDrawings(doc: PDDocument, layer: Layer, ids: Set<Id>, dt: number): void {
  if (!dt) return;
  const moving = layer.drawings.filter((d) => ids.has(d.id));
  layer.drawings = layer.drawings.filter((d) => !ids.has(d.id));
  for (const d of moving) d.start = Math.max(0, d.start + dt);
  for (const d of moving) placeDrawing(doc, layer, d);
}

/** Drawings shown anywhere in the frames [from, to] (inclusive). */
export function drawingsInRange(layer: Layer, from: number, to: number): Drawing[] {
  return layer.drawings.filter((d) => d.start <= to && end(d) > from).sort((a, b) => a.start - b.start);
}

/** Reverse the order of the drawings that start in [from, to], keeping their holds. */
export function reverseRange(layer: Layer, from: number, to: number): void {
  const ds = drawingsInRange(layer, from, to);
  if (ds.length < 2) return;
  const s0 = ds[0].start;
  const e0 = end(ds[ds.length - 1]);
  for (const d of ds) d.start = s0 + e0 - end(d);
  sortDrawings(layer);
}

/** Retime (stretch) the drawings that start in [from, to] by a factor; later drawings ripple. */
export function retimeRange(layer: Layer, from: number, to: number, factor: number): void {
  const ds = drawingsInRange(layer, from, to);
  if (!ds.length || factor <= 0) return;
  const s0 = ds[0].start;
  const oldEnd = end(ds[ds.length - 1]);
  let cursor = s0;
  const plan = ds.map((d) => {
    const ns = Math.max(cursor, s0 + Math.round((d.start - s0) * factor));
    const ne = Math.max(ns + 1, s0 + Math.round((end(d) - s0) * factor));
    cursor = ne;
    return { d, ns, ne };
  });
  const delta = cursor - oldEnd;
  for (const o of layer.drawings) if (!ds.includes(o) && o.start >= oldEnd) o.start += delta;
  for (const p of plan) {
    p.d.start = p.ns;
    p.d.length = p.ne - p.ns;
  }
  sortDrawings(layer);
}

/** Set the drawings that start in [from, to] on ones, twos, threes...: consecutive, n frames each. */
export function setOnN(layer: Layer, from: number, to: number, n: number): void {
  const ds = drawingsInRange(layer, from, to);
  if (!ds.length) return;
  const step = Math.max(1, Math.round(n));
  const s0 = ds[0].start;
  const oldEnd = end(ds[ds.length - 1]);
  const newEnd = s0 + ds.length * step;
  for (const o of layer.drawings) if (!ds.includes(o) && o.start >= oldEnd) o.start += newEnd - oldEnd;
  ds.forEach((d, i) => {
    d.start = s0 + i * step;
    d.length = step;
  });
  sortDrawings(layer);
}

// ---------------------------------------------------------------- clipboard

export interface CellClip {
  /** Frames covered (from the first copied start). */
  span: number;
  /** One entry per copied layer, top-to-bottom order as selected. */
  layers: { drawings: CellClipDrawing[] }[];
}

export interface CellClipDrawing {
  /** Start relative to the first copied frame. */
  start: number;
  length: number;
  strokes: Stroke[];
  /** Tracks (keys) of those strokes, targets still the source ids; key times as in the source. */
  tracks?: Track[];
  /** Frame the drawing started at when copied (pasted keys move by the difference). */
  origStart?: number;
}

/** Copy drawings starting in [from, to] on each layer (strokes deep-copied, positions relative). */
export function copyCells(doc: PDDocument, layers: Layer[], from: number, to: number): CellClip {
  let span = to - from + 1;
  const out: CellClip = { span, layers: [] };
  for (const l of layers) {
    const ds = drawingsInRange(l, from, to);
    out.layers.push({
      drawings: ds.map((d) => {
        span = Math.max(span, end(d) - from);
        const ids = new Set(d.strokes);
        return {
          start: d.start - from,
          length: d.length,
          strokes: d.strokes.map((id) => doc.strokes.find((s) => s.id === id)).filter((s): s is Stroke => !!s).map((s) => JSON.parse(JSON.stringify(s)) as Stroke),
          tracks: doc.tracks.filter((t) => ids.has(t.target)).map((t) => JSON.parse(JSON.stringify(t)) as Track),
          origStart: d.start,
        };
      }),
    });
  }
  out.span = span;
  return out;
}

/** Paste a clip at `frame`, first clip layer onto `layers[0]` and so on (overwrite). */
export function pasteCells(doc: PDDocument, layers: Layer[], frame: number, clip: CellClip): Drawing[] {
  const made: Drawing[] = [];
  clip.layers.forEach((cl, i) => {
    const layer = layers[i];
    if (!layer || isCompLayer(layer)) return;
    for (const cd of cl.drawings) {
      const ids: Id[] = [];
      const map = new Map<Id, Id>();
      for (const s of cd.strokes) {
        const c = JSON.parse(JSON.stringify(s)) as Stroke;
        c.id = newId('k');
        c.seed = newSeed();
        doc.strokes.push(c);
        ids.push(c.id);
        map.set(s.id, c.id);
      }
      const d: Drawing = { id: newId('d'), start: Math.max(0, frame + cd.start), length: cd.length, strokes: ids };
      cloneTracks(doc, cd.tracks ?? [], map, d.start - (cd.origStart ?? d.start));
      placeDrawing(doc, layer, d);
      made.push(d);
    }
  });
  return made;
}

// ---------------------------------------------------------------- layers

export function duplicateLayer(doc: PDDocument, layer: Layer): Layer {
  const copy = JSON.parse(JSON.stringify(layer)) as Layer;
  copy.id = newId('L');
  copy.name = `${layer.name} copy`;
  copy.drawings = layer.drawings.map((d) => ({ ...JSON.parse(JSON.stringify(d)), id: newId('d'), strokes: cloneStrokes(doc, d.strokes) }));
  if (isCompLayer(copy)) {
    // clips are objects with ids (keys target them): new ids, their keys copied
    const map = new Map<Id, Id>();
    copy.clips = copy.clips.map((c) => {
      const id = newId('clp');
      map.set(c.id, id);
      return { ...c, id };
    });
    cloneTracks(doc, [...doc.tracks], map);
  }
  doc.layers.splice(doc.layers.indexOf(layer) + 1, 0, copy);
  return copy;
}

/** Remove a layer and the strokes only it used. */
export function deleteLayer(doc: PDDocument, layer: Layer): void {
  const i = doc.layers.indexOf(layer);
  if (i < 0) return;
  doc.layers.splice(i, 1);
  dropStrokes(doc, layer.drawings.flatMap((d) => d.strokes));
  // a comp layer's clips take their keys along
  const clips = new Set(layerClips(layer).map((c) => c.id));
  if (clips.size) for (let k = doc.tracks.length - 1; k >= 0; k--) if (clips.has(doc.tracks[k].target)) doc.tracks.splice(k, 1);
}

/** Keep persistent layers' single drawing covering the whole project. */
export function fitPersistentLayers(doc: PDDocument): void {
  for (const l of doc.layers) {
    if (!isPersistent(l)) continue;
    if (!l.drawings.length) l.drawings.push({ id: newId('d'), start: 0, length: doc.settings.frames, strokes: [] });
    const d = l.drawings[0];
    d.start = 0;
    d.length = Math.max(1, doc.settings.frames);
  }
}

/**
 * The project got longer (oldFrames -> doc.settings.frames): what reached the old end follows the new
 * end. Each layer's last drawing that ended at (or past) the old end is held to the new end (the out
 * mark: extendedRangeOut). Without this, a drawing held
 * to the end of a 240-frame project stops at 240 after extending to 480: the strokes (and every force,
 * noise or grain moving them) vanish or freeze from the old end on. Shortening changes nothing (drawings
 * keep their length, so shortening then lengthening restores them).
 */
export function extendToProjectEnd(doc: PDDocument, oldFrames: number): void {
  const n = doc.settings.frames;
  if (!(n > oldFrames)) return;
  for (const l of doc.layers) {
    if (isPersistent(l) || !l.drawings.length) continue;
    let last = l.drawings[0];
    for (const d of l.drawings) if (d.start + d.length > last.start + last.length) last = d;
    if (last.start + last.length >= oldFrames && last.start + last.length < n) last.length = n - last.start;
  }
}

/** Out mark after the project grew from oldFrames to frames: one on the old last frame follows the end. */
export function extendedRangeOut(rangeOut: unknown, oldFrames: number, frames: number): number | undefined {
  return typeof rangeOut === 'number' && frames > oldFrames && rangeOut >= oldFrames - 1 ? frames - 1 : undefined;
}

export function moveLayer(doc: PDDocument, layerId: Id, toIndex: number): void {
  const i = doc.layers.findIndex((l) => l.id === layerId);
  if (i < 0) return;
  const [l] = doc.layers.splice(i, 1);
  doc.layers.splice(Math.max(0, Math.min(doc.layers.length, toIndex)), 0, l);
}

/**
 * Merge `upper` into `lower` (upper is removed). The result has a drawing for every span where either
 * layer shows something; its strokes are lower's then upper's. Strokes that end up in more than one
 * drawing are cloned for the later ones.
 */
export function mergeLayers(doc: PDDocument, upper: Layer, lower: Layer): void {
  if (isCompLayer(upper) || isCompLayer(lower)) return; // clips are not drawings (frames/ops.ts says why)
  const cuts = new Set<number>();
  for (const l of [upper, lower]) for (const d of l.drawings) {
    cuts.add(d.start);
    cuts.add(end(d));
  }
  const pts = [...cuts].sort((a, b) => a - b);
  const used = new Set<Id>();
  const take = (ids: Id[]): Id[] => {
    const fresh = ids.filter((id) => !used.has(id));
    const again = ids.filter((id) => used.has(id));
    fresh.forEach((id) => used.add(id));
    return [...fresh, ...cloneStrokes(doc, again)];
  };
  const result: Drawing[] = [];
  let prev: { lo?: Drawing; up?: Drawing; d: Drawing } | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const lo = drawingAtFrame(lower, a);
    const up = drawingAtFrame(upper, a);
    if (!lo && !up) {
      prev = null;
      continue;
    }
    if (prev && prev.lo === lo && prev.up === up && end(prev.d) === a) {
      prev.d.length += b - a;
      continue;
    }
    const d: Drawing = { id: lo && !result.some((r) => r.id === lo.id) ? lo.id : newId('d'), start: a, length: b - a, strokes: [...take(lo?.strokes ?? []), ...take(up?.strokes ?? [])] };
    result.push(d);
    prev = { lo, up, d };
  }
  lower.drawings = result;
  const ui = doc.layers.indexOf(upper);
  if (ui >= 0) doc.layers.splice(ui, 1);
}
