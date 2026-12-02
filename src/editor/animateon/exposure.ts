/**
 * Animate On vs one-frame drawings (TVPaint rule: a new drawing lasts one frame). A draw-on that runs past
 * the end of the drawing that holds its strokes would vanish when the playhead leaves that drawing, so the
 * dialog offers to extend the drawing's exposure over the animation or to move the strokes to a persistent
 * layer. Pure model functions (mutate the document; wrap in a timelineCommand).
 */
import { newId, type Drawing, type Id, type Layer, type PDDocument } from '../../core';
import { end, setHold } from '../frames/timeline';

export type ExposureFix = 'extend' | 'persistent' | 'leave';

export interface ShortDrawing {
  layer: Layer;
  drawing: Drawing;
  /** Frame the drawing must be shown through (inclusive). */
  needEnd: number;
  /** Selected strokes in this drawing. */
  strokes: Id[];
  /** Later drawings on the layer would move (ripple) when the hold is extended. */
  pushesLater: boolean;
}

/**
 * Drawings holding the strokes whose exposure ends before `lastFrame` (inclusive; the last animated frame).
 * Persistent layers always cover the project.
 */
export function shortDrawings(doc: PDDocument, strokeIds: Id[], lastFrame: number): ShortDrawing[] {
  const want = new Set(strokeIds);
  const needEnd = Math.ceil(lastFrame - 1e-6);
  const out: ShortDrawing[] = [];
  for (const layer of doc.layers) {
    if (layer.persistent === true) continue;
    for (const d of layer.drawings) {
      const mine = d.strokes.filter((s) => want.has(s));
      if (!mine.length || end(d) - 1 >= needEnd) continue;
      out.push({ layer, drawing: d, needEnd, strokes: mine, pushesLater: layer.drawings.some((o) => o !== d && o.start >= end(d)) });
    }
  }
  return out;
}

/** Hold each short drawing through its needed frame (later drawings on the layer move later, TVPaint ripple). */
export function extendExposure(doc: PDDocument, strokeIds: Id[], lastFrame: number): void {
  for (const s of shortDrawings(doc, strokeIds, lastFrame)) {
    const layer = doc.layers.find((l) => l.id === s.layer.id);
    const d = layer?.drawings.find((x) => x.id === s.drawing.id);
    if (layer && d) setHold(layer, d, s.needEnd + 1 - d.start);
  }
}

/**
 * Move the strokes of short drawings to a persistent layer (one drawing over the whole project): the nearest
 * persistent layer above the strokes' layer, else a new one inserted just above it. Drawings left empty are removed.
 * Returns the persistent layer's id.
 */
export function moveToPersistentLayer(doc: PDDocument, strokeIds: Id[], lastFrame: number): Id | undefined {
  const shorts = shortDrawings(doc, strokeIds, lastFrame);
  if (!shorts.length) return undefined;
  const srcLayer = shorts[0].layer;
  const at = doc.layers.indexOf(srcLayer);
  let target = doc.layers.slice(at + 1).find((l) => l.persistent === true && !l.locked);
  const frames = Math.max(1, doc.settings.frames, Math.ceil(lastFrame) + 1);
  if (!target) {
    target = { id: newId('L'), name: `${srcLayer.name} (animated)`, visible: true, opacity: 1, persistent: true, drawings: [{ id: newId('d'), start: 0, length: frames, strokes: [] }] };
    doc.layers.splice(at + 1, 0, target);
  }
  let hold = target.drawings[0];
  if (!hold) {
    hold = { id: newId('d'), start: 0, length: frames, strokes: [] };
    target.drawings.push(hold);
  }
  for (const s of shorts) {
    const moving = new Set(s.strokes);
    s.drawing.strokes = s.drawing.strokes.filter((id) => !moving.has(id));
    hold.strokes.push(...s.strokes);
    if (!s.drawing.strokes.length) s.layer.drawings.splice(s.layer.drawings.indexOf(s.drawing), 1);
  }
  return target.id;
}

export function applyExposureFix(doc: PDDocument, fix: ExposureFix, strokeIds: Id[], lastFrame: number): void {
  if (fix === 'extend') extendExposure(doc, strokeIds, lastFrame);
  else if (fix === 'persistent') moveToPersistentLayer(doc, strokeIds, lastFrame);
}
