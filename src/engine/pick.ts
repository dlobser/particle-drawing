/**
 * Analytic stroke picking on the CPU: project baked samples to canvas pixels and measure the
 * distance from the pointer to each segment. Topmost (last drawn) hit wins.
 */
import { vec4, type mat4 } from 'gl-matrix';
import { SAMPLE_FLOATS, S_POS, S_WIDTH } from './bake/layout';
import type { FrameSize, ViewProjection } from './camera';

export interface PickCandidate {
  id: string;
  data: Float32Array;
  count: number;
  model: mat4 | Float32Array;
}

/** Project a baked stroke to canvas px: [x0, y0, halfWidthPx0, x1, ...]. */
export function projectBaked(c: PickCandidate, vp: ViewProjection, s: FrameSize): Float32Array {
  const out = new Float32Array(c.count * 3);
  const p = vec4.create();
  const q = vec4.create();
  for (let i = 0; i < c.count; i++) {
    const o = i * SAMPLE_FLOATS;
    vec4.set(p, c.data[o + S_POS], c.data[o + S_POS + 1], c.data[o + S_POS + 2], 1);
    vec4.transformMat4(q, p, c.model as mat4);
    vec4.transformMat4(q, q, vp.viewProj);
    const w = q[3] > 1e-6 ? q[3] : 1e-6;
    out[i * 3] = ((q[0] / w + 1) / 2) * s.canvasW;
    out[i * 3 + 1] = ((1 - q[1] / w) / 2) * s.canvasH;
    out[i * 3 + 2] = (0.5 * c.data[o + S_WIDTH] * vp.pxScale) / w;
  }
  return out;
}

export function pickStrokeAt(cands: PickCandidate[], vp: ViewProjection, s: FrameSize, px: number, py: number, tolPx = 6): string | null {
  for (let k = cands.length - 1; k >= 0; k--) {
    const pts = projectBaked(cands[k], vp, s);
    const n = cands[k].count;
    for (let i = 0; i < n; i++) {
      const ax = pts[i * 3], ay = pts[i * 3 + 1];
      const bx = i + 1 < n ? pts[i * 3 + 3] : ax, by = i + 1 < n ? pts[i * 3 + 4] : ay;
      const r = Math.max(tolPx, pts[i * 3 + 2] + 2);
      if (distToSegment(px, py, ax, ay, bx, by) <= r) return cands[k].id;
    }
  }
  return null;
}

export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
