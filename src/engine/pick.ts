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
  /** Fills (core/fill.ts): the samples are triangles (3 per triangle); a click inside one hits. */
  area?: boolean;
  /** Fills: contour rings (xyz, candidate model space) for the outline. */
  rings?: number[][];
  /** Drawn by a clip (engine/comps): `id` is then the clip id; `strokeId` the instance stroke (none for a render clip's card). */
  clip?: { clipId: string; layerId: string; compId: string; strokeId?: string };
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
  const k = pickCandidateAt(cands, vp, s, px, py, tolPx);
  return k < 0 ? null : cands[k].id;
}

/**
 * Index of the topmost candidate under a canvas pixel (-1 when none). A render clip's card (an area that is
 * a clip with no stroke: its picture, mostly transparent) is a last resort, so strokes and fills under or
 * over it stay pickable.
 */
export function pickCandidateAt(cands: PickCandidate[], vp: ViewProjection, s: FrameSize, px: number, py: number, tolPx = 6): number {
  let card = -1;
  for (let k = cands.length - 1; k >= 0; k--) {
    const pts = projectBaked(cands[k], vp, s);
    const n = cands[k].count;
    if (cands[k].area) {
      const isCard = !!cands[k].clip && !cands[k].clip!.strokeId;
      if ((!isCard || card < 0) && insideTriangles(pts, n, px, py)) {
        if (!isCard) return k;
        card = k;
      }
      continue;
    }
    for (let i = 0; i < n; i++) {
      const ax = pts[i * 3], ay = pts[i * 3 + 1];
      const bx = i + 1 < n ? pts[i * 3 + 3] : ax, by = i + 1 < n ? pts[i * 3 + 4] : ay;
      const r = Math.max(tolPx, pts[i * 3 + 2] + 2);
      if (distToSegment(px, py, ax, ay, bx, by) <= r) return k;
    }
  }
  return card;
}

export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Point inside any projected triangle (pts from projectBaked, 3 samples per triangle). */
export function insideTriangles(pts: Float32Array, count: number, px: number, py: number): boolean {
  for (let t = 0; t + 2 < count; t += 3) {
    const ax = pts[t * 3], ay = pts[t * 3 + 1], bx = pts[t * 3 + 3], by = pts[t * 3 + 4], cx = pts[t * 3 + 6], cy = pts[t * 3 + 7];
    const d1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    const d2 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
    const d3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
    const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
    if (!(neg && pos)) return true;
  }
  return false;
}

/** Fill outline: every ring projected to canvas px and closed, one after another ([x, y, 0] per point). */
export function projectRings(rings: number[][], model: mat4 | Float32Array, vp: ViewProjection, s: FrameSize): Float32Array {
  const out: number[] = [];
  const p = vec4.create();
  for (const r of rings) {
    const n = Math.floor(r.length / 3);
    for (let i = 0; i <= n; i++) {
      const k = (i % n) * 3;
      vec4.set(p, r[k], r[k + 1], r[k + 2], 1);
      vec4.transformMat4(p, p, model as mat4);
      vec4.transformMat4(p, p, vp.viewProj);
      const w = p[3] > 1e-6 ? p[3] : 1e-6;
      out.push(((p[0] / w + 1) / 2) * s.canvasW, ((1 - p[1] / w) / 2) * s.canvasH, 0);
    }
  }
  return new Float32Array(out);
}
