/**
 * Bake stage for strokes on mesh surfaces (modifier `meshBind`, engine/modifiers/meshBind.mod.ts):
 *  - every baked sample is bound to the rest mesh (binding.ts; cached per stroke while its rest samples
 *    and the mesh stay the same);
 *  - static meshes: sample normals follow the interpolated mesh normal (cross-sections hug the model);
 *  - deforming meshes (skin, morph, file animation): samples move with their triangles at the frame's
 *    pose, tangents / normals / sides are rebuilt.
 * Pure function of (rest samples, mesh, pose), so a frame always bakes the same.
 */
import { S_NORMAL, S_POS, S_SIDE, S_TAN, SAMPLE_FLOATS, type BakedStroke } from '../../bake/layout';
import { composeTransform, m4inv, pivotOf, transformPoint } from '../xform';
import type { Transform } from '../../../core/types';
import { bindPoints, boundPoint, type MeshGeometry, type PointBinding } from './binding';
import type { MeshRuntime } from './store';
import type { MeshPose } from './types';

interface CachedBinding {
  sig: number;
  version: number;
  binding: PointBinding;
}
const bindings = new Map<string, CachedBinding>();

export function restGeometry(rt: MeshRuntime): MeshGeometry {
  return { positions: rt.rest.positions, normals: rt.rest.normals, indices: rt.model.indices };
}

function isIdentityTransform(t: Transform | undefined): boolean {
  if (!t) return true;
  const z = (v: ArrayLike<number> | undefined, d: number) => !v || Array.from(v).every((x) => Math.abs(x - d) < 1e-12);
  return z(t.t, 0) && z(t.r, 0) && z(t.s, 1) && z(pivotOf(t), 0);
}

/** Mesh-local sample positions (applying the stroke's own transform when it has one). */
function samplePoints(baked: BakedStroke, own: ArrayLike<number> | null): Float32Array {
  const out = new Float32Array(baked.count * 3);
  for (let i = 0; i < baked.count; i++) {
    const o = i * SAMPLE_FLOATS + S_POS;
    const p = own ? transformPoint(own, [baked.data[o], baked.data[o + 1], baked.data[o + 2]]) : [baked.data[o], baked.data[o + 1], baked.data[o + 2]];
    out[i * 3] = p[0];
    out[i * 3 + 1] = p[1];
    out[i * 3 + 2] = p[2];
  }
  return out;
}

/** Binding of a stroke's rest samples (cached by stroke id + sample signature + mesh version). */
export function strokeBinding(strokeId: string, rt: MeshRuntime, pts: Float32Array): PointBinding {
  const count = pts.length / 3;
  let sig = count;
  for (let i = 0; i < pts.length; i++) sig = (sig * 1.0000001 + pts[i] * ((i % 7) + 1.1)) % 1e12;
  const c = bindings.get(strokeId);
  if (c && c.sig === sig && c.version === rt.version) return c.binding;
  const binding = bindPoints(restGeometry(rt), rt.bvh, pts, count);
  bindings.set(strokeId, { sig, version: rt.version, binding });
  return binding;
}

export function forgetBinding(strokeId?: string): void {
  if (strokeId) bindings.delete(strokeId);
  else bindings.clear();
}

/**
 * Apply the mesh to a stroke's baked samples in place: bind (cached), then move to `pose` (or only set
 * normals when pose is the rest pose).
 */
export function applyMeshToBake(baked: BakedStroke, strokeId: string, transform: Transform | undefined, rt: MeshRuntime, pose: MeshPose): void {
  if (baked.count < 1) return;
  const own = isIdentityTransform(transform) ? null : composeTransform(transform);
  const inv = own ? m4inv(own) : null;
  const pts = samplePoints(baked, own);
  const binding = strokeBinding(strokeId, rt, pts);
  const deforming = pose !== rt.rest;
  const geo: MeshGeometry = deforming ? { positions: pose.positions, normals: pose.normals, indices: rt.model.indices } : restGeometry(rt);
  const d = baked.data;
  const nrm = new Float32Array(baked.count * 3);
  const n3 = [0, 0, 0];
  for (let i = 0; i < baked.count; i++) {
    const p = boundPoint(geo, binding, i, n3);
    // normals: the stroke's own transform is rotation/scale only in practice; map the normal by its inverse transpose
    nrm[i * 3] = n3[0];
    nrm[i * 3 + 1] = n3[1];
    nrm[i * 3 + 2] = n3[2];
    if (!deforming) continue;
    const q = inv ? transformPoint(inv, p) : p;
    const o = i * SAMPLE_FLOATS + S_POS;
    d[o] = q[0];
    d[o + 1] = q[1];
    d[o + 2] = q[2];
  }
  if (inv) {
    // normals into the stroke's own space: n' = transpose(own) n (own = rotation x scale)
    for (let i = 0; i < baked.count; i++) {
      const x = nrm[i * 3], y = nrm[i * 3 + 1], z = nrm[i * 3 + 2];
      const a = own!;
      const nx = a[0] * x + a[1] * y + a[2] * z, ny = a[4] * x + a[5] * y + a[6] * z, nz = a[8] * x + a[9] * y + a[10] * z;
      const l = Math.hypot(nx, ny, nz) || 1;
      nrm[i * 3] = nx / l;
      nrm[i * 3 + 1] = ny / l;
      nrm[i * 3 + 2] = nz / l;
    }
  }
  rebuildFrames(baked, nrm, deforming);
}

/** Tangents from positions (when moved), normals orthonormalised against them, side = tangent x normal. */
function rebuildFrames(baked: BakedStroke, nrm: Float32Array, recomputeTangents: boolean): void {
  const d = baked.data, n = baked.count;
  for (let i = 0; i < n; i++) {
    const o = i * SAMPLE_FLOATS;
    let tx = d[o + S_TAN], ty = d[o + S_TAN + 1], tz = d[o + S_TAN + 2];
    if (recomputeTangents && n > 1) {
      const a = Math.max(0, i - 1) * SAMPLE_FLOATS, b = Math.min(n - 1, i + 1) * SAMPLE_FLOATS;
      const dx = d[b + S_POS] - d[a + S_POS], dy = d[b + S_POS + 1] - d[a + S_POS + 1], dz = d[b + S_POS + 2] - d[a + S_POS + 2];
      const l = Math.hypot(dx, dy, dz);
      if (l > 1e-9) {
        tx = dx / l;
        ty = dy / l;
        tz = dz / l;
        d[o + S_TAN] = tx;
        d[o + S_TAN + 1] = ty;
        d[o + S_TAN + 2] = tz;
      }
    }
    let nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    const k = nx * tx + ny * ty + nz * tz;
    nx -= tx * k;
    ny -= ty * k;
    nz -= tz * k;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) continue;
    nx /= l;
    ny /= l;
    nz /= l;
    d[o + S_NORMAL] = nx;
    d[o + S_NORMAL + 1] = ny;
    d[o + S_NORMAL + 2] = nz;
    d[o + S_SIDE] = ty * nz - tz * ny;
    d[o + S_SIDE + 1] = tz * nx - tx * nz;
    d[o + S_SIDE + 2] = tx * ny - ty * nx;
  }
}
