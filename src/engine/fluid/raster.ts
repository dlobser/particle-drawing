/**
 * Emitters and walls drawn into grid masks from the strokes at one frame (spec: "using their width;
 * an emitter only emits from the part that has drawn on"). Strokes are marked with
 *   stroke.fluid = { role: 'emitter' | 'wall', direction: 'along' | 'sideways' | 'outward',
 *                    source: 'width' | 'pressure' | 'constant', amount }
 * Positions come from the evaluated scene (keyed transforms, groups), projected into the domain plane.
 */
import { mat4 } from 'gl-matrix';
import { drawingAt } from '../../core/defaults';
import { readParam } from '../../core/properties/resolve';
import { RAW_STRIDE, type PDDocument, type Stroke } from '../../core/types';
import { SAMPLE_FLOATS, S_POS, S_SIDE, S_WIDTH } from '../bake/layout';
import type { EvaluatedScene } from '../evaluate';
import { ageAt, headTimeTable } from '../forces/age';
import { carrierBaked } from '../forces/follow';
import { domainWorld, type Domain } from './settings';

export type FluidRole = 'none' | 'emitter' | 'wall';

export interface FluidMark {
  role: FluidRole;
  direction: 'along' | 'sideways' | 'outward';
  source: 'width' | 'pressure' | 'constant';
  amount: number;
}

export function fluidMark(s: Stroke): FluidMark {
  const S = s as unknown as Record<string, unknown>;
  const r = <T>(p: string) => readParam<T>(S, 'stroke', p);
  const role = String(r('fluid.role') ?? 'none');
  return {
    role: role === 'emitter' || role === 'wall' ? role : 'none',
    direction: (String(r('fluid.direction') ?? 'along') as FluidMark['direction']),
    source: (String(r('fluid.source') ?? 'width') as FluidMark['source']),
    amount: Number(r('fluid.amount') ?? 1),
  };
}

export interface Masks {
  solid: Float32Array;
  emitX: Float32Array;
  emitY: Float32Array;
  emitD: Float32Array;
}

export function emptyMasks(n: number): Masks {
  return { solid: new Float32Array(n), emitX: new Float32Array(n), emitY: new Float32Array(n), emitD: new Float32Array(n) };
}

/** One rasterised segment input (grid coords), exported for tests. */
export interface Seg {
  ax: number; ay: number; bx: number; by: number;
  /** radius in cells */
  r: number;
  /** side direction at the segment (grid space, unit) */
  sx: number; sy: number;
  /** emit acceleration magnitude (cells/s²) */
  mag: number;
}

/** Stamp one capsule into the masks. */
export function stampSegment(m: Masks, w: number, h: number, s: Seg, role: 'emitter' | 'wall', dir: FluidMark['direction'], weight: Float32Array): void {
  const r = Math.max(s.r, 0.75);
  const x0 = Math.max(0, Math.floor(Math.min(s.ax, s.bx) - r)), x1 = Math.min(w - 1, Math.ceil(Math.max(s.ax, s.bx) + r));
  const y0 = Math.max(0, Math.floor(Math.min(s.ay, s.by) - r)), y1 = Math.min(h - 1, Math.ceil(Math.max(s.ay, s.by) + r));
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const l2 = dx * dx + dy * dy;
  const ll = Math.sqrt(l2) || 1;
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
    const px = i + 0.5, py = j + 0.5;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((px - s.ax) * dx + (py - s.ay) * dy) / l2)) : 0;
    const cx = s.ax + dx * t, cy = s.ay + dy * t;
    const ox = px - cx, oy = py - cy;
    const dist = Math.hypot(ox, oy);
    if (dist > r) continue;
    const k = j * w + i;
    if (role === 'wall') {
      m.solid[k] = 1;
      continue;
    }
    const wt = 1 - (dist / r) * (dist / r);
    if (wt <= weight[k]) continue;
    weight[k] = wt;
    let ex: number, ey: number;
    if (dir === 'along') { ex = dx / ll; ey = dy / ll; }
    else if (dir === 'sideways') { ex = s.sx; ey = s.sy; }
    else if (dist > 1e-3) { ex = ox / dist; ey = oy / dist; }
    else { ex = s.sx; ey = s.sy; }
    m.emitX[k] = ex * s.mag * wt;
    m.emitY[k] = ey * s.mag * wt;
    m.emitD[k] = wt * 4;
  }
}

/**
 * Masks for frame t. `cellsPerUnit` converts units to cells; `emitterStrength` (units/s²) x the stroke's
 * amount x its width / pressure factor gives the acceleration. Walls block cells under the stroke width.
 */
export function rasterize(
  doc: PDDocument, scene: EvaluatedScene, domain: Domain, w: number, h: number, emitterStrength: number,
  strokes?: (s: Stroke) => boolean,
): Masks {
  const m = emptyMasks(w * h);
  const weight = new Float32Array(w * h);
  const dw = domainWorld(scene.worldMatrices.get(domain.surface), domain);
  const inv = mat4.invert(mat4.create(), dw) ?? mat4.create();
  const cpu = w / domain.size[0], cpv = h / domain.size[1];
  const fps = scene.settings.fps || 24;
  const t = scene.time;
  for (const es of scene.strokes) {
    const mark = fluidMark(es.stroke);
    if (mark.role === 'none' || (strokes && !strokes(es.stroke))) continue;
    const docStroke = doc.strokes.find((s) => s.id === es.stroke.id) ?? es.stroke;
    const baked = carrierBaked(es.stroke);
    if (baked.count < 1) continue;
    const M = mat4.multiply(mat4.create(), inv, es.model as mat4);
    const scale = Math.hypot(M[0], M[1], M[2]) || 1;
    const start = drawingAt(es.layer, scene.frame)?.start ?? 0;
    const ages = headTimeTable(doc, docStroke, start);
    const raw = docStroke.raw;
    const rawCount = raw?.count ?? 0;
    const pressureAt = (u: number) => {
      if (!raw || rawCount < 1) return 1;
      const i = Math.min(rawCount - 1, Math.round(u * (rawCount - 1)));
      const pr = Number(raw.data[i * RAW_STRIDE + 3]);
      return Number.isFinite(pr) ? pr : 1;
    };
    const d = baked.data;
    const n = baked.count;
    const mean = Math.max(baked.meanWidth, 1e-6);
    const pt = (i: number) => {
      const o = i * SAMPLE_FLOATS;
      const x = d[o + S_POS], y = d[o + S_POS + 1], z = d[o + S_POS + 2];
      const lx = M[0] * x + M[4] * y + M[8] * z + M[12], ly = M[1] * x + M[5] * y + M[9] * z + M[13];
      return [(lx / domain.size[0] + 0.5) * w, (ly / domain.size[1] + 0.5) * h];
    };
    const visible = (u: number) => ageAt(ages, u, t, fps) >= 0;
    let prev = pt(0);
    for (let i = 0; i < Math.max(1, n - 1); i++) {
      const j = Math.min(i + 1, n - 1);
      const next = pt(j);
      const u = n > 1 ? (i + 0.5) / (n - 1) : 0;
      if (visible(n > 1 ? j / (n - 1) : 0)) {
        const o = i * SAMPLE_FLOATS;
        const width = d[o + S_WIDTH] * scale;
        const sx0 = M[0] * d[o + S_SIDE] + M[4] * d[o + S_SIDE + 1] + M[8] * d[o + S_SIDE + 2];
        const sy0 = M[1] * d[o + S_SIDE] + M[5] * d[o + S_SIDE + 1] + M[9] * d[o + S_SIDE + 2];
        const sl = Math.hypot(sx0 * cpu, sy0 * cpv) || 1;
        const factor = mark.source === 'width' ? d[o + S_WIDTH] / mean : mark.source === 'pressure' ? pressureAt(u) : 1;
        stampSegment(m, w, h, {
          ax: prev[0], ay: prev[1], bx: next[0], by: next[1], r: (width / 2) * cpu,
          sx: (sx0 * cpu) / sl, sy: (sy0 * cpv) / sl, mag: emitterStrength * cpu * mark.amount * factor,
        }, mark.role, mark.direction, weight);
      }
      prev = next;
    }
  }
  return m;
}
