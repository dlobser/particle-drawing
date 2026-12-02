/** Pair editing on the current document (one undo step each): pair, unpair, reverse. */
import type { Id, Layer } from '../../core';
import { pairsToEntries, setPair as setPairEntries, type ResolvedPair } from '../../core/tween';
import { docStore } from '../state/session';
import { currentPairs as pairsOf, segmentFor } from './model';
import { setPairsOp } from './ops';

export function currentPairs(layer: Layer, drawingId: Id): ResolvedPair[] {
  return pairsOf(docStore.doc, layer, drawingId);
}

const layerById = (id: Id) => docStore.doc.layers.find((l) => l.id === id);

/** Pair a (first key) with b (next key); their previous partners become unpaired. */
export function setPair(layerId: Id, drawingId: Id, a: Id | null, b: Id | null, reverse?: boolean): void {
  const layer = layerById(layerId);
  if (!layer) return;
  setPairsOp(layerId, drawingId, setPairEntries(currentPairs(layer, drawingId), a, b, reverse), a && b ? 'Pair strokes' : 'Unpair stroke');
}

/** Flip the direction of a pair (auto -> the opposite of what auto chose is not known here: cycle auto -> reversed -> not reversed). */
export function cycleReverse(layerId: Id, drawingId: Id, index: number): void {
  const layer = layerById(layerId);
  if (!layer) return;
  const pairs = currentPairs(layer, drawingId).map((p) => ({ ...p }));
  const p = pairs[index];
  if (!p) return;
  p.reverse = p.reverse === undefined ? true : p.reverse ? false : undefined;
  setPairsOp(layerId, drawingId, pairsToEntries(pairs), 'Reverse pair');
}

export function unpair(layerId: Id, drawingId: Id, index: number): void {
  const layer = layerById(layerId);
  if (!layer) return;
  const pairs = currentPairs(layer, drawingId);
  const p = pairs[index];
  if (!p || !p.a || !p.b) return;
  const next: ResolvedPair[] = pairs.filter((_, i) => i !== index);
  next.push({ a: p.a, b: null }, { a: null, b: p.b });
  setPairsOp(layerId, drawingId, pairsToEntries(next), 'Unpair strokes');
}

export { segmentFor };
