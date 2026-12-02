/**
 * Where the selection manipulator sits: the world-space bounding-box centre of what is selected.
 * Strokes contribute their curve (sampled, in stroke-local space, through the stroke's full model
 * matrix); groups contribute the strokes they carry (any depth) or their origin when empty; other
 * nodes contribute their world origin. Pure maths, no DOM.
 */
import type { Id, SceneNode, Stroke, StrokeCurve, Transform } from '../../core';
import { curveSampler } from '../../curves/nurbsStroke';
import type { EvaluatedScene } from '../../engine/evaluate';
import { composeTransform, getTranslation, m4mul, transformPoint, type M4 } from '../../engine/scene/xform';
import type { Vec3 } from '../../core/types';

export interface Box3 {
  min: Vec3;
  max: Vec3;
}

const SAMPLES_PER_SPAN = 8;
const localCache = new WeakMap<object, { sum: number; pts: Float64Array }>();

function checksum(curve: StrokeCurve): number {
  let s = curve.count * 31 + (curve.closed ? 7 : 0);
  const p = curve.points;
  for (let i = 0; i < p.length; i++) s += p[i] * ((i % 13) + 1);
  return s;
}

/** Points along a curve in its own (surface-local) space, cached per points array (checked by a checksum). */
export function curveOutlinePoints(curve: StrokeCurve): Float64Array {
  const key = curve.points as object | undefined;
  const sum = checksum(curve);
  const hit = key ? localCache.get(key) : undefined;
  if (hit && hit.sum === sum) return hit.pts;
  const out: number[] = [];
  if (curve.count > 0 && curve.points.length >= 3) {
    const sampler = curveSampler(curve);
    const n = Math.max(2, Math.min(512, sampler.spans * SAMPLES_PER_SPAN + 1));
    for (let i = 0; i < n; i++) {
      const p = sampler.sample(i / (n - 1)).position;
      out.push(p[0], p[1], p[2]);
    }
    // anchors too (exact ends and corners)
    for (let i = 0; i < curve.count; i++) out.push(curve.points[i * 9], curve.points[i * 9 + 1], curve.points[i * 9 + 2]);
  }
  const arr = new Float64Array(out);
  if (key) localCache.set(key, { sum, pts: arr });
  return arr;
}

export function emptyBox(): Box3 {
  return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
}

export function growBox(b: Box3, p: ArrayLike<number>): void {
  for (let k = 0; k < 3; k++) {
    if (p[k] < b.min[k]) b.min[k] = p[k];
    if (p[k] > b.max[k]) b.max[k] = p[k];
  }
}

export const boxValid = (b: Box3) => b.min[0] <= b.max[0];
export const boxCentre = (b: Box3): Vec3 => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];

/** Grow `b` by a stroke's curve through `model` (stroke-local -> world). */
export function growByCurve(b: Box3, curve: StrokeCurve, model: ArrayLike<number>): void {
  const pts = curveOutlinePoints(curve);
  for (let i = 0; i < pts.length; i += 3) growBox(b, transformPoint(model, [pts[i], pts[i + 1], pts[i + 2]]));
}

/** Full world matrix of a stroke at the scene's frame (evaluated stroke if shown, else parent x own transform). */
export function strokeModel(scene: EvaluatedScene, stroke: Stroke): { model: M4; stroke: Stroke } {
  const es = scene.strokes.find((s) => s.stroke.id === stroke.id);
  if (es) return { model: es.model as unknown as M4, stroke: es.stroke };
  const t = stroke.transform as Transform | undefined;
  return { model: m4mul(scene.strokeParentWorld(stroke), composeTransform(t)), stroke };
}

function isUnder(nodes: Map<Id, SceneNode>, id: Id | undefined, ancestor: Id): boolean {
  let cur = id;
  for (let guard = 0; cur && guard < 256; guard++) {
    if (cur === ancestor) return true;
    cur = nodes.get(cur)?.parent ?? undefined;
  }
  return false;
}

export type BoundsItem = { kind: 'stroke'; obj: Stroke } | { kind: 'node'; obj: SceneNode };

/** World bounding box of the selection (null when empty). */
export function selectionBox(scene: EvaluatedScene, items: BoundsItem[], allStrokes: readonly Stroke[]): Box3 | null {
  const b = emptyBox();
  for (const it of items) {
    if (it.kind === 'stroke') {
      const { model, stroke } = strokeModel(scene, it.obj);
      growByCurve(b, stroke.curve, model);
      continue;
    }
    const n = it.obj;
    if (n.type === 'group') {
      let any = false;
      for (const es of scene.strokes) {
        const g = es.stroke.group as Id | undefined;
        if (!g || !isUnder(scene.nodes, g, n.id)) continue;
        growByCurve(b, es.stroke.curve, es.model);
        any = true;
      }
      if (!any) {
        // strokes of this group not shown on this frame: fall back to every member stroke
        for (const s of allStrokes) {
          if (!s.group || !isUnder(scene.nodes, s.group as Id, n.id)) continue;
          const { model, stroke } = strokeModel(scene, s);
          growByCurve(b, stroke.curve, model);
          any = true;
        }
      }
      if (any) continue;
    }
    const w = scene.worldMatrices.get(n.id);
    if (w) growBox(b, getTranslation(w));
  }
  return boxValid(b) ? b : null;
}
