/**
 * Curved surfaces: the bake seeds frames from +Z (right for planes). For strokes on a sphere or
 * cylinder, re-derive each sample's normal from the surface shape at that point (the normal the
 * brush stored per anchor comes from the same shape.frame()), orthonormalised against the tangent,
 * so cross-sections and thickness follow the surface.
 */
import type { Stroke } from '../../core/types';
import { SAMPLE_FLOATS, S_NORMAL, S_POS, S_SIDE, S_TAN } from '../bake/layout';
import { shapeFor, type SurfaceParams } from '../scene/surfaces';
import { registerModifier } from './registry';

function surfaceShape(stroke: Stroke, nodes: Map<string, { shape?: unknown }>): SurfaceParams | null {
  const n = nodes.get(stroke.surface) as unknown as SurfaceParams | undefined;
  // meshes: meshBind.mod.ts sets normals from the mesh (and follows deformation)
  if (!n || !n.shape || n.shape === 'plane' || n.shape === 'mesh') return null;
  return n;
}

registerModifier({
  id: 'surfaceNormal',
  label: 'Surface normals',
  order: 1,
  appliesTo: (stroke, ctx) => surfaceShape(stroke, ctx.scene.nodes as never) !== null,
  displace(baked, stroke, ctx) {
    const params = surfaceShape(stroke, ctx.scene.nodes as never);
    if (!params) return;
    const shape = shapeFor(params);
    const d = baked.data;
    for (let i = 0; i < baked.count; i++) {
      const o = i * SAMPLE_FLOATS;
      const n = shape.frame([d[o + S_POS], d[o + S_POS + 1], d[o + S_POS + 2]]).normal;
      const t = [d[o + S_TAN], d[o + S_TAN + 1], d[o + S_TAN + 2]];
      const k = n[0] * t[0] + n[1] * t[1] + n[2] * t[2];
      let nx = n[0] - t[0] * k, ny = n[1] - t[1] * k, nz = n[2] - t[2] * k;
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-6) continue;
      nx /= l;
      ny /= l;
      nz /= l;
      d[o + S_NORMAL] = nx;
      d[o + S_NORMAL + 1] = ny;
      d[o + S_NORMAL + 2] = nz;
      // side = tangent x normal (right of travel)
      d[o + S_SIDE] = t[1] * nz - t[2] * ny;
      d[o + S_SIDE + 1] = t[2] * nx - t[0] * nz;
      d[o + S_SIDE + 2] = t[0] * ny - t[1] * nx;
    }
  },
});
