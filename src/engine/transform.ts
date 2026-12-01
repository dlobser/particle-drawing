/** Node transforms -> matrices. Implementation (pivot, rotation orders) lives in scene/xform.ts. */
import type { mat4 } from 'gl-matrix';
import type { Transform } from '../core/types';
import { composeTransform } from './scene/xform';

/** Local matrix T * P * R * S * P^-1 (float64). Rotation order follows Maya: "XYZ" = X first. */
export function transformToMatrix(t: Transform | undefined): mat4 {
  return composeTransform(t);
}
