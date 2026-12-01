/** Node transforms -> matrices. */
import { mat4, quat } from 'gl-matrix';
import type { Transform } from '../core/types';

export function transformToMatrix(t: Transform | undefined): mat4 {
  const out = mat4.create();
  if (!t) return out;
  const q = quat.create();
  // gl-matrix fromEuler uses degrees and a given order (lowercase).
  quat.fromEuler(q, t.r[0], t.r[1], t.r[2], (t.order ?? 'XYZ').toLowerCase() as 'xyz');
  mat4.fromRotationTranslationScale(out, q, t.t, t.s);
  return out;
}
