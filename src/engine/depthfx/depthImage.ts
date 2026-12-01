/**
 * Depth output pass (spec "depth": "a depth pass can be rendered alongside the picture"): a linear
 * depth image (view-space distance along the camera axis, in units; Infinity = empty) of the
 * frame's strokes, rasterised on the CPU from the baked samples (line width discs, nearest wins).
 * Requested with `renderFrame(t, { depthImage: (img) => ... })` (engine.ts), for exports and Forge.
 */
import type { FrameSize, ViewProjection } from '../camera';

export interface DepthImage {
  width: number;
  height: number;
  /** Row-major, top row first. */
  data: Float32Array;
}

/** Splat discs [x, y, depth] (canvas px) of radius radiusPx (per stroke or per point) into a min-depth image. */
export function depthImageFromSamples(width: number, height: number, strokes: { px: [number, number, number, number?][]; radiusPx: number }[]): Float32Array {
  const img = new Float32Array(width * height).fill(Infinity);
  for (const s of strokes) {
    for (let k = 0; k < s.px.length; k++) {
      const [x, y, z, rr] = s.px[k];
      const r = Math.max(0.5, rr ?? s.radiusPx);
      const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(width - 1, Math.ceil(x + r));
      const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(height - 1, Math.ceil(y + r));
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          if (Math.hypot(px + 0.5 - x, py + 0.5 - y) > r) continue;
          const i = py * width + px;
          if (z < img[i]) img[i] = z;
        }
      }
    }
  }
  return img;
}

export interface DepthCandidate {
  data: Float32Array;
  count: number;
  model: ArrayLike<number>;
}

/**
 * Project baked samples (24 floats each: pos xyz, width ...) with the frame's matrices and splat them.
 * Output size = the canvas/target size of the frame.
 */
export function depthImageFromCandidates(cands: DepthCandidate[], vp: ViewProjection, size: FrameSize): DepthImage {
  const W = Math.max(1, Math.round(size.canvasW)), H = Math.max(1, Math.round(size.canvasH));
  const V = vp.view as unknown as ArrayLike<number>, P = vp.proj as unknown as ArrayLike<number>;
  const strokes: { px: [number, number, number, number][]; radiusPx: number }[] = [];
  for (const c of cands) {
    const M = c.model;
    const pts: [number, number, number, number][] = [];
    let prev: [number, number, number, number] | null = null;
    for (let i = 0; i < c.count; i++) {
      const o = i * 24;
      const x = c.data[o], y = c.data[o + 1], z = c.data[o + 2], width = c.data[o + 3];
      const wx = M[0] * x + M[4] * y + M[8] * z + M[12], wy = M[1] * x + M[5] * y + M[9] * z + M[13], wz = M[2] * x + M[6] * y + M[10] * z + M[14];
      const vx = V[0] * wx + V[4] * wy + V[8] * wz + V[12], vy = V[1] * wx + V[5] * wy + V[9] * wz + V[13];
      const vz = V[2] * wx + V[6] * wy + V[10] * wz + V[14], vw = V[3] * wx + V[7] * wy + V[11] * wz + V[15];
      const cx = P[0] * vx + P[4] * vy + P[8] * vz + P[12] * vw, cy = P[1] * vx + P[5] * vy + P[9] * vz + P[13] * vw;
      const cw = P[3] * vx + P[7] * vy + P[11] * vz + P[15] * vw;
      if (cw <= 1e-6) {
        prev = null;
        continue;
      }
      const sx = (cx / cw * 0.5 + 0.5) * W, sy = (1 - (cy / cw * 0.5 + 0.5)) * H;
      const depth = -vz;
      const r = Math.max(0.5, (width / 2) * vp.pxScale / cw);
      const cur: [number, number, number, number] = [sx, sy, depth, r];
      if (prev) {
        const steps = Math.min(64, Math.ceil(Math.hypot(sx - prev[0], sy - prev[1]) / Math.max(0.75, Math.min(r, prev[3]))));
        for (let k = 1; k < steps; k++) {
          const t = k / steps;
          pts.push([prev[0] + (sx - prev[0]) * t, prev[1] + (sy - prev[1]) * t, prev[2] + (depth - prev[2]) * t, prev[3] + (r - prev[3]) * t]);
        }
      }
      pts.push(cur);
      prev = cur;
    }
    strokes.push({ px: pts, radiusPx: 1 });
  }
  return { width: W, height: H, data: depthImageFromSamples(W, H, strokes) };
}
