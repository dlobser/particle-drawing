/**
 * Clips at a time (pure): what the comp layers of an evaluated comp show. evaluateScene fills
 * `scene.clips` with `evaluateClips`; the engine draws them (comps/expand.ts, docs/ARCHITECTURE.md
 * "Comps and clips").
 *
 * Clip matrix (parent world <- inner comp world):
 *   M = W(clip.parent node, else identity) x composeTransform(clip.transform) x translate(-anchor)
 * so the inner point `anchor` lands at `transform.t`, and rotation / scale turn around it.
 */
import type { mat4 } from 'gl-matrix';
import { clipActiveAt, clipInnerTime, compFrames, isCompLayer, layerClips } from '../../core/comps';
import { completeTransform, type Clip, type ClipMode, type Id, type Layer, type PDDocument, type Vec3 } from '../../core/types';
import { composeTransform, m4, m4mul } from '../scene/xform';

export interface EvaluatedClip {
  /** The clip with its keyed values applied (a copy when tracks / drivers target it). */
  clip: Clip;
  /** Its comp layer (evaluated) and that layer's index in the parent's layers (draw order). */
  layer: Layer;
  layerIndex: number;
  /** Inner comp shown. */
  compId: Id;
  /** Inner comp time (frames, fractional allowed) after speed / reverse / freeze / remap / loop. */
  innerTime: number;
  /** Parent world <- inner world (float64). */
  matrix: mat4;
  /** Clip opacity x comp layer opacity, 0..1. */
  opacity: number;
  mode: ClipMode;
}

/** The clip's matrix (parent world <- inner world), `parentWorld` = W(clip.parent) when it has one. */
export function clipMatrix(clip: Pick<Clip, 'transform' | 'anchor'>, parentWorld?: ArrayLike<number>): mat4 {
  const local = composeTransform(completeTransform(clip.transform));
  const a = (clip.anchor ?? [0, 0, 0]) as Vec3;
  const shift = m4();
  shift[12] = -(Number(a[0]) || 0);
  shift[13] = -(Number(a[1]) || 0);
  shift[14] = -(Number(a[2]) || 0);
  const m = m4mul(local, shift);
  return parentWorld ? m4mul(parentWorld, m) : m;
}

/**
 * Active clips of an evaluated comp at `time`, bottom layer first (at most one per comp layer: clips on a
 * layer never overlap). `layers` = the evaluated layers in document order, `evaluatedClip(c)` = the keyed
 * copy of a clip (or the clip), `worldOf(id)` = node world matrices of the same evaluation.
 */
export function evaluateClips(
  doc: PDDocument,
  layers: readonly Layer[],
  time: number,
  evaluatedClip: (c: Clip) => Clip,
  worldOf: (id: Id) => mat4 | undefined,
): EvaluatedClip[] {
  const out: EvaluatedClip[] = [];
  layers.forEach((layer, layerIndex) => {
    if (!isCompLayer(layer) || layer.visible === false) return;
    for (const raw of layerClips(layer)) {
      // range from the document clip (start / length are not keyable); values from the keyed copy
      if (!(time >= raw.start - 1e-9 && time < raw.start + raw.length - 1e-9)) continue;
      const clip = evaluatedClip(raw);
      if (!clipActiveAt(clip, time)) continue;
      const parentWorld = clip.parent ? worldOf(clip.parent) : undefined;
      const layerOpacity = Math.min(1, Math.max(0, Number(layer.opacity ?? 1)));
      out.push({
        clip,
        layer,
        layerIndex,
        compId: clip.comp,
        innerTime: clipInnerTime(clip, time, compFrames(doc, clip.comp)),
        matrix: clipMatrix(clip, parentWorld),
        opacity: Math.min(1, Math.max(0, Number(clip.opacity ?? 1))) * layerOpacity,
        mode: clip.mode === 'render' ? 'render' : 'scene',
      });
      break;
    }
  });
  return out;
}
