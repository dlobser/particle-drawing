/**
 * Tweens and morphs in the evaluated scene (a scene expander, runs before echo so effects apply to the
 * computed strokes). Pure function of (document, time):
 *  - strokes with morph targets (`stroke.morph`) are replaced by their blend at the evaluated value;
 *  - on a tweened layer, at a time strictly between two key drawings, the layer's strokes are replaced
 *    by the in-betweens (ids `<base stroke id>~tw`, `stroke.__tween`, `stroke.__bakeKey` = hash of the
 *    computed shape, so the bake cache re-bakes only when the pose changes and the image cache keys by it).
 */
import { mat4 } from 'gl-matrix';
import { applyMorph, evaluateLayerTween, readMorph, tweenEnabled, type TweenContext } from '../../core/tween';
import type { Id, PDDocument, Stroke } from '../../core/types';
import { sceneExpanders, type EvaluatedScene, type EvaluatedStroke } from '../evaluate';

/** Tween context over an evaluated scene (morphs applied). */
export function sceneTweenContext(scene: EvaluatedScene, doc: PDDocument): TweenContext {
  const morphed = new Map<Id, Stroke>();
  const get = (id: Id): Stroke | undefined => {
    let s = morphed.get(id);
    if (s) return s;
    const raw = scene.strokeById?.get(id) ?? doc.strokes.find((x) => x.id === id);
    if (!raw || raw.visible === false) return undefined;
    s = readMorph(raw) ? applyMorph(raw) : raw;
    morphed.set(id, s);
    return s;
  };
  const model = (s: Stroke) => (scene.strokeModel ? scene.strokeModel(s) : mat4.create());
  return {
    stroke: get,
    toBase(base, other) {
      const mb = model(base), mo = model(other);
      if (mat4.exactEquals(mb, mo)) return null;
      const inv = mat4.invert(mat4.create(), mb);
      if (!inv) return null;
      return mat4.multiply(mat4.create(), inv, mo) as Float32Array;
    },
    look: (id) => scene.looks.get(id),
  };
}

export function expandTweens(scene: EvaluatedScene, doc: PDDocument): void {
  const hasMorph = scene.strokes.some((es) => readMorph(es.stroke));
  // simple mode: no in-betweens (each frame shows its own drawing, held as usual); morph targets stay
  const tweened = !scene.simple && doc.layers.some((l) => tweenEnabled(l));
  if (!hasMorph && !tweened) return;
  const ctx = sceneTweenContext(scene, doc);
  if (hasMorph) {
    for (const es of scene.strokes) {
      if (!readMorph(es.stroke)) continue;
      const m = ctx.stroke(es.stroke.id);
      if (m && m !== es.stroke) {
        es.stroke = m;
        es.animated = true;
      }
    }
  }
  if (!tweened) return;
  doc.layers.forEach((docLayer, layerIndex) => {
    if (!tweenEnabled(docLayer)) return;
    const layer = scene.layers?.[layerIndex] ?? docLayer;
    if (layer.visible === false) return;
    const res = evaluateLayerTween(docLayer, scene.time, ctx);
    if (!res) return;
    // replace whatever this layer shows at this frame (a held key) with the in-betweens, in place
    let at = scene.strokes.findIndex((es) => es.layerIndex === layerIndex);
    const kept = scene.strokes.filter((es) => es.layerIndex !== layerIndex);
    if (at < 0) {
      at = kept.findIndex((es) => es.layerIndex > layerIndex);
      if (at < 0) at = kept.length;
    }
    const made: EvaluatedStroke[] = res.strokes.map((stroke) => ({
      stroke,
      layer,
      layerIndex,
      model: scene.strokeModel ? scene.strokeModel(stroke) : mat4.create(),
      animated: true,
    }));
    kept.splice(at, 0, ...made);
    scene.strokes.length = 0;
    scene.strokes.push(...kept);
  });
}

// first: echo, symmetry and forces then see the computed strokes
sceneExpanders.unshift(expandTweens);

/** Source stroke of an in-between (`<id>~tw` -> its key stroke id). */
export const tweenSourceId = (s: Stroke): Id | null => {
  const t = s.__tween as { a?: Id | null; b?: Id | null } | undefined;
  return t ? t.a ?? t.b ?? null : null;
};
