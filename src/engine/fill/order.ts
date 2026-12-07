/**
 * Scene expander: puts every fill at its place in the draw order (directly beneath its first boundary, or
 * right after its last one with `fill.order = 'above'`; core/fill.ts orderFills). Runs at the end of
 * evaluateScene, so every consumer of `scene.strokes` (viewport, image cache, bakes, file renders, onion
 * ghosts, aux passes) draws fills in the same place.
 */
import { orderFills } from '../../core/fill';
import { sceneExpanders, type EvaluatedScene } from '../evaluate';

export function orderSceneFills(scene: EvaluatedScene): void {
  const next = orderFills(scene.strokes, (es) => es.stroke, (es) => es.layerIndex);
  if (next !== scene.strokes) scene.strokes = next;
}

// replace an older copy after a hot reload instead of adding a second one
type Tagged = { __pdFillOrder?: boolean };
(orderSceneFills as Tagged).__pdFillOrder = true;
const at = sceneExpanders.findIndex((f) => (f as Tagged).__pdFillOrder === true);
if (at >= 0) sceneExpanders[at] = orderSceneFills;
else sceneExpanders.push(orderSceneFills);
