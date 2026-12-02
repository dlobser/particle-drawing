/**
 * Rest-pose storage for strokes on deforming meshes. A pen stroke drawn at frame f lands on the mesh's
 * pose at f; its points are converted to the rest pose (closest triangle on the pose, same barycentrics
 * and offset on the rest triangle) so the bake binding (engine/scene/mesh/deformStroke.ts) puts it back
 * exactly where it was drawn at f and moves it with the mesh at every other frame.
 * "Rebind" applies the same conversion to strokes already on the mesh (e.g. after Move To Surface or
 * Project Onto Surface at a posed frame): their stored points are taken as seen at the current frame.
 */
import { setProperty, type Id, type SceneNode, type Stroke } from '../../core';
import { bindOne, boundPoint, type MeshGeometry, type PointBinding } from '../../engine/scene/mesh/binding';
import { closestPointBvh, interpNormal } from '../../engine/scene/mesh/bvh';
import { meshClipTime, meshPoseAt, meshRuntime, poseBounds, type MeshNodeFields, type MeshRuntime } from '../../engine/scene/mesh/store';
import { forgetBinding } from '../../engine/scene/mesh/deformStroke';
import { docStore } from '../state/session';

export function meshDeformsAt(node: MeshNodeFields, frame: number): boolean {
  const rt = meshRuntime(node);
  return !!rt && meshClipTime(rt, node, frame, docStore.doc.settings.fps) !== null;
}

interface Mapper {
  map(p: number[]): number[];
  normal(p: number[]): number[];
}

function mapper(rt: MeshRuntime, node: MeshNodeFields, frame: number): Mapper {
  const pose = meshPoseAt(rt, node, frame, docStore.doc.settings.fps);
  const bounds = poseBounds(rt, pose);
  const posed: MeshGeometry = { positions: pose.positions, normals: pose.normals, indices: rt.model.indices };
  const rest: MeshGeometry = { positions: rt.rest.positions, normals: rt.rest.normals, indices: rt.model.indices };
  const one: PointBinding = { tri: new Uint32Array(1), u: new Float32Array(1), v: new Float32Array(1), off: new Float32Array(3) };
  const bind = (p: number[]) => {
    const c = closestPointBvh(rt.bvh, pose.positions, rt.model.indices, p, Infinity, bounds);
    if (!c) return false;
    bindOne(posed, one, 0, [p[0], p[1], p[2]], c.tri, c.u, c.v);
    return true;
  };
  return {
    map(p) {
      if (!bind(p)) return p;
      return boundPoint(rest, one, 0);
    },
    normal(p) {
      if (!bind(p)) return [0, 0, 1];
      return interpNormal(rt.rest.normals, rt.model.indices, one.tri[0], one.u[0], one.v[0]);
    },
  };
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

function mapArray(a: readonly number[], m: Mapper, stride = 3, offset = 0): number[] {
  const out = a.slice();
  for (let i = offset; i + 2 < a.length; i += stride) {
    const q = m.map([a[i], a[i + 1], a[i + 2]]);
    out[i] = r4(q[0]);
    out[i + 1] = r4(q[1]);
    out[i + 2] = r4(q[2]);
  }
  return out;
}

/** The stroke's curve / raw / normals converted from the pose at `frame` to the rest pose. */
export function strokeToRest(stroke: Stroke, node: MeshNodeFields, frame: number): Partial<Stroke> {
  const rt = meshRuntime(node);
  if (!rt) return {};
  const m = mapper(rt, node, frame);
  const curve = { ...stroke.curve, points: mapArray(stroke.curve.points, m) };
  const nurbs = (stroke.curve as { nurbs?: { cvs: number[] } }).nurbs;
  if (nurbs?.cvs) (curve as { nurbs?: unknown }).nurbs = { ...nurbs, cvs: mapArray(nurbs.cvs, m) };
  const out: Partial<Stroke> = { curve };
  if (stroke.raw) {
    const stride = stroke.raw.layout ? stroke.raw.layout.split(' ').length : 8;
    out.raw = { ...stroke.raw, data: mapArray(stroke.raw.data, m, stride, 0) };
  }
  const normals: number[] = [];
  const pts = curve.points;
  for (let i = 0; i + 2 < pts.length; i += 9) {
    // normals of the rest anchors
    const posedAnchor = [stroke.curve.points[i], stroke.curve.points[i + 1], stroke.curve.points[i + 2]];
    normals.push(...m.normal(posedAnchor).map((v) => Math.round(v * 1e5) / 1e5));
  }
  out.normals = normals;
  return out;
}

/** Rebind strokes on a mesh at a frame (one undo step). Returns how many changed. */
export function rebindStrokes(nodeId: Id, strokeIds: Id[], frame: number): number {
  const node = docStore.doc.nodes.find((n) => n.id === nodeId) as (SceneNode & MeshNodeFields) | undefined;
  if (!node || !meshRuntime(node)) return 0;
  const strokes = docStore.doc.strokes.filter((s) => strokeIds.includes(s.id) && s.surface === nodeId);
  if (!strokes.length) return 0;
  docStore.beginGesture('Rebind strokes to mesh');
  try {
    for (const s of strokes) {
      const patch = strokeToRest(s, node, frame);
      for (const [k, v] of Object.entries(patch)) docStore.execute(setProperty(s.id, k, v, 'Rebind strokes to mesh'));
      forgetBinding(s.id);
    }
  } finally {
    docStore.endGesture();
  }
  return strokes.length;
}
