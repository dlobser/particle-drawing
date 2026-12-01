/**
 * Canvas <-> stroke-local mapping for editing. A stroke's points live in its surface's local space;
 * the model matrix (surface world x stroke transform) comes from the evaluated scene.
 */
import { mat4, vec4 } from 'gl-matrix';
import type { Id, Stroke } from '../../core';
import type { Vec3 } from '../../curves/vec3';
import { canvasRay, intersectSurfacePlane, worldToCanvas } from '../../engine/camera';
import { evaluateScene, type EvaluatedScene } from '../../engine/evaluate';
import type { FrameView } from '../../engine/frameCamera';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';

let cacheKey = '';
let cache: { scene: EvaluatedScene; models: Map<Id, mat4> } | null = null;

export function sceneNow(): { scene: EvaluatedScene; models: Map<Id, mat4> } {
  const st = useEditor.getState();
  const key = `${st.revision}|${st.frame}`;
  if (!cache || key !== cacheKey) {
    const scene = evaluateScene(docStore.doc, st.frame);
    const models = new Map<Id, mat4>();
    for (const es of scene.strokes) models.set(es.stroke.id, es.model);
    cache = { scene, models };
    cacheKey = key;
  }
  return cache;
}

export function modelOf(stroke: Stroke): mat4 {
  const m = sceneNow().models.get(stroke.id);
  if (m) return m;
  const surf = sceneNow().scene.worldMatrices.get(stroke.surface);
  return surf ?? mat4.create();
}

export function localToWorld(model: mat4, p: Vec3): Vec3 {
  const v = vec4.transformMat4(vec4.create(), vec4.fromValues(p[0], p[1], p[2], 1), model);
  return [v[0] / v[3], v[1] / v[3], v[2] / v[3]];
}

export function worldToLocal(model: mat4, p: Vec3): Vec3 {
  const inv = mat4.invert(mat4.create(), model) ?? mat4.create();
  return localToWorld(inv, p);
}

export function toCanvas(fv: FrameView, model: mat4, p: Vec3): [number, number] | null {
  const c = worldToCanvas(localToWorld(model, p), fv.vp, fv.size);
  return c ? [c[0], c[1]] : null;
}

/** Canvas pixel onto the stroke's surface plane (local coords), keeping z = `z` of the plane. */
export function fromCanvas(fv: FrameView, model: mat4, px: number, py: number): Vec3 | null {
  return intersectSurfacePlane(canvasRay(px, py, fv.vp, fv.size), model);
}

/** Map a local point through a 2D canvas-space function and back onto the plane. */
export function viaCanvas(fv: FrameView, model: mat4, fn: (x: number, y: number) => [number, number]): (p: Vec3) => Vec3 {
  return (p) => {
    const c = toCanvas(fv, model, p);
    if (!c) return p;
    const [x, y] = fn(c[0], c[1]);
    const q = fromCanvas(fv, model, x, y);
    return q ? [q[0], q[1], p[2]] : p;
  };
}

export function pointInPolygon(x: number, y: number, poly: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

export const dpr = () => (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
