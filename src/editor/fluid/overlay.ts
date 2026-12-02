/**
 * Fluid viewport overlay (never rendered to files): each fluid's domain (dashed, orange when the cache
 * is stale, with a label), emitter strokes in orange with direction ticks, wall strokes in red.
 */
import { mat4 } from 'gl-matrix';
import type { Vec3 } from '../../core';
import { worldToCanvas } from '../../engine/camera';
import type { EvaluatedScene } from '../../engine/evaluate';
import type { FrameView } from '../../engine/frameCamera';
import { SAMPLE_FLOATS, S_POS, S_SIDE, S_TAN } from '../../engine/bake/layout';
import { carrierBaked } from '../../engine/forces/follow';
import type { SimMeta } from '../../engine/fluid/cache';
import { fluidMark } from '../../engine/fluid/raster';
import { domainWorld, fluidDomain } from '../../engine/fluid/settings';
import { transformPoint } from '../../engine/scene/xform';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { fluidNodes, staleOf } from './commands';
import { useFluidUi } from './state';

type G = CanvasRenderingContext2D;
const dpr = () => globalThis.devicePixelRatio || 1;

function line(g: G, fv: FrameView, pts: Vec3[], closed = false) {
  let started = false;
  g.beginPath();
  for (const p of closed ? [...pts, pts[0]] : pts) {
    const c = worldToCanvas(p, fv.vp, fv.size);
    if (!c || c[2] < fv.vp.camera.near) {
      started = false;
      continue;
    }
    if (started) g.lineTo(c[0], c[1]);
    else g.moveTo(c[0], c[1]);
    started = true;
  }
  g.stroke();
}

export function drawFluidOverlay(_pane: string, g: G, fv: FrameView, scene: EvaluatedScene): void {
  if (!useFluidUi.getState().overlay) return;
  const doc = docStore.doc;
  const fluids = fluidNodes(doc);
  const marked = scene.strokes.filter((es) => fluidMark(es.stroke).role !== 'none');
  if (!fluids.length && !marked.length) return;
  const d = dpr();
  const sel = new Set(useEditor.getState().selection);
  g.save();
  for (const n of fluids) {
    const dom = fluidDomain(n);
    const W = domainWorld(scene.worldMatrices.get(dom.surface), dom);
    const [hw, hh] = [dom.size[0] / 2, dom.size[1] / 2];
    const meta = n.sim as SimMeta | undefined;
    const stale = staleOf(n);
    const col = !meta ? 'rgba(90,200,255,0.8)' : stale !== null ? 'rgba(255,170,40,0.95)' : 'rgba(90,230,200,0.9)';
    g.strokeStyle = col;
    g.fillStyle = col;
    g.lineWidth = (sel.has(n.id) ? 2 : 1) * d;
    g.setLineDash([8 * d, 5 * d]);
    line(g, fv, ([[-hw, -hh, 0], [hw, -hh, 0], [hw, hh, 0], [-hw, hh, 0]] as Vec3[]).map((p) => transformPoint(W, p)), true);
    g.setLineDash([]);
    const c = worldToCanvas(transformPoint(W, [-hw, hh, 0]), fv.vp, fv.size);
    if (c && c[2] >= fv.vp.camera.near) {
      g.font = `${11 * d}px sans-serif`;
      const status = !meta ? 'no sim (Run sim)' : stale !== null ? `STALE from ${stale} (Re-run)` : `sim ${meta.start}-${meta.end}`;
      g.fillText(`${n.name ?? 'Fluid'} · ${status}`, c[0] + 4 * d, c[1] - 6 * d);
    }
  }
  for (const es of marked) {
    const mark = fluidMark(es.stroke);
    const b = carrierBaked(es.stroke);
    if (b.count < 2) continue;
    const M = es.model as mat4;
    const pts: Vec3[] = [];
    for (let i = 0; i < b.count; i++) {
      const o = i * SAMPLE_FLOATS + S_POS;
      pts.push(transformPoint(M, [b.data[o], b.data[o + 1], b.data[o + 2]]));
    }
    const emitter = mark.role === 'emitter';
    g.strokeStyle = emitter ? 'rgba(255,140,30,0.9)' : 'rgba(255,60,60,0.9)';
    g.lineWidth = (emitter ? 2 : 3) * d;
    g.setLineDash(emitter ? [] : [4 * d, 3 * d]);
    line(g, fv, pts);
    g.setLineDash([]);
    if (!emitter) continue;
    // direction ticks
    const step = Math.max(1, Math.floor(b.count / 8));
    for (let i = step >> 1; i < b.count; i += step) {
      const o = i * SAMPLE_FLOATS;
      const k = mark.direction === 'along' ? S_TAN : S_SIDE;
      const len = 18;
      const p = [b.data[o + S_POS], b.data[o + S_POS + 1], b.data[o + S_POS + 2]];
      const dir = [b.data[o + k], b.data[o + k + 1], b.data[o + k + 2]];
      const a = transformPoint(M, p as Vec3);
      const tip = transformPoint(M, [p[0] + dir[0] * len, p[1] + dir[1] * len, p[2] + dir[2] * len]);
      line(g, fv, [a, tip]);
      if (mark.direction === 'outward') line(g, fv, [a, transformPoint(M, [p[0] - dir[0] * len, p[1] - dir[1] * len, p[2] - dir[2] * len])]);
    }
  }
  g.restore();
}
