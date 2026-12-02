/**
 * Strokes on imported meshes (engine/scene/mesh): normals from the mesh, and for deforming meshes
 * (skins, morph targets, file animation on the project timeline) the baked samples follow their
 * triangles at the frame's pose. Runs before every other displacement (forces, smear ...).
 */
import { applyMeshToBake } from '../scene/mesh/deformStroke';
import { isMeshNode, meshClipTime, meshPoseAt, meshRuntime } from '../scene/mesh/store';
import { registerModifier, type ModifierContext } from './registry';
import type { Stroke, Transform } from '../../core/types';

const meshOf = (stroke: Stroke, ctx: ModifierContext) => {
  const n = ctx.scene.nodes.get(stroke.surface);
  return isMeshNode(n) ? n : null;
};

registerModifier({
  id: 'meshBind',
  label: 'Mesh binding',
  order: 2,
  appliesTo: (stroke, ctx) => {
    const n = meshOf(stroke, ctx);
    return !!n && !!meshRuntime(n);
  },
  timeDependent: (stroke, ctx) => {
    const n = meshOf(stroke, ctx);
    const rt = n && meshRuntime(n);
    return !!rt && meshClipTime(rt, n, ctx.time, ctx.scene.settings.fps) !== null;
  },
  displace(baked, stroke, ctx) {
    const n = meshOf(stroke, ctx);
    const rt = n && meshRuntime(n);
    if (!rt) return;
    const pose = meshPoseAt(rt, n, ctx.time, ctx.scene.settings.fps);
    applyMeshToBake(baked, stroke.id, stroke.transform as Transform | undefined, rt, pose);
  },
});
