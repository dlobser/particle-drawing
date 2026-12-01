/**
 * Re-derive sample normals (and side vectors) from a curved surface's shape: the same rule as the
 * `surfaceNormal` modifier, usable on any sample range. The live (pen-down) stroke uses it so strokes
 * on spheres and cylinders preview with their final cross-section before pen-up.
 */
import { SAMPLE_FLOATS, S_NORMAL, S_POS, S_SIDE, S_TAN } from '../bake/layout';
import { shapeFor, type SurfaceParams } from './surfaces';

/** Curved surface params of a node, or null for planes / non-surfaces. */
export function curvedSurface(node: unknown): SurfaceParams | null {
  const n = node as SurfaceParams | undefined;
  if (!n || !n.shape || n.shape === 'plane') return null;
  return n;
}

/** Rewrite normals/sides of samples [from, to) in `data` from the surface shape. */
export function reframeOnSurface(data: Float32Array, from: number, to: number, params: SurfaceParams): void {
  const shape = shapeFor(params);
  for (let i = Math.max(0, from); i < to; i++) {
    const o = i * SAMPLE_FLOATS;
    const n = shape.frame([data[o + S_POS], data[o + S_POS + 1], data[o + S_POS + 2]]).normal;
    const tx = data[o + S_TAN], ty = data[o + S_TAN + 1], tz = data[o + S_TAN + 2];
    const k = n[0] * tx + n[1] * ty + n[2] * tz;
    let nx = n[0] - tx * k, ny = n[1] - ty * k, nz = n[2] - tz * k;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) continue;
    nx /= l;
    ny /= l;
    nz /= l;
    data[o + S_NORMAL] = nx;
    data[o + S_NORMAL + 1] = ny;
    data[o + S_NORMAL + 2] = nz;
    data[o + S_SIDE] = ty * nz - tz * ny;
    data[o + S_SIDE + 1] = tz * nx - tx * nz;
    data[o + S_SIDE + 2] = tx * ny - ty * nx;
  }
}
