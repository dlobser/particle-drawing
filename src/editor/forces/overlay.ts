/**
 * Viewport guides for forces and vector fields (never rendered to files): each force's falloff
 * shape and radius at its evaluated place (following forces ride their line), direction arrows for
 * directional kinds, and the active field as arrows or animated streamlines.
 */
import { mat4 } from 'gl-matrix';
import type { Vec3 } from '../../core';
import { worldToCanvas } from '../../engine/camera';
import type { EvaluatedScene } from '../../engine/evaluate';
import type { FrameView } from '../../engine/frameCamera';
import { fieldGridAt, gridToLocal, listFields, sampleGrid } from '../../engine/forces/field';
import { prepareForces, readForce } from '../../engine/forces/prepare';
import { effectFactor } from '../effects/effects';
import { KIND_LABEL, R_RADIUS, R_SHAPE, SHAPES, type ForceKind } from '../../engine/forces/record';
import { composeTransform, transformPoint } from '../../engine/scene/xform';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { useForcesUi } from './state';

type G = CanvasRenderingContext2D;
const dpr = () => globalThis.devicePixelRatio || 1;

function poly(g: G, fv: FrameView, pts: Vec3[], closed = false) {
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

function ring(world: mat4, r: number, axis: 0 | 1 | 2, z = 0): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const c = Math.cos(a) * r, s = Math.sin(a) * r;
    const p: Vec3 = axis === 2 ? [c, s, z] : axis === 1 ? [c, z, s] : [z, c, s];
    out.push(transformPoint(world, p));
  }
  return out;
}

export function drawForcesOverlay(pane: string, g: G, fv: FrameView, scene: EvaluatedScene): void {
  const ui = useForcesUi.getState();
  const d = dpr();
  if (ui.showForces) {
    const frame = prepareForces(docStore.doc, scene);
    const sel = new Set(useEditor.getState().selection);
    for (const f of frame.forces) {
      const selected = sel.has(f.id);
      // fading in / out (active range): the gizmo fades with it, never below a third
      const k = 0.35 + 0.65 * effectFactor(docStore.doc, { id: f.id, kind: 'force', name: '', owner: 'node:force', prefix: '', attached: '' }, scene.time);
      const alpha = (pane === 'render' && !selected ? 0.35 : selected ? 1 : 0.7) * k;
      g.strokeStyle = selected ? `rgba(80,200,255,${alpha})` : `rgba(190,120,255,${alpha})`;
      g.fillStyle = g.strokeStyle;
      g.lineWidth = (selected ? 1.5 : 1) * d;
      g.setLineDash([]);
      const r = f.rec[R_RADIUS];
      const shape = SHAPES[Math.round(f.rec[R_SHAPE])] ?? 'sphere';
      const W = f.world;
      if (shape === 'sphere') {
        poly(g, fv, ring(W, r, 2), true);
        if (pane !== 'render' || selected) {
          g.setLineDash([3 * d, 3 * d]);
          poly(g, fv, ring(W, r, 1), true);
          poly(g, fv, ring(W, r, 0), true);
          g.setLineDash([]);
        }
      } else if (shape === 'cylinder') {
        poly(g, fv, ring(W, r, 2), true);
        g.setLineDash([3 * d, 3 * d]);
        poly(g, fv, ring(W, r, 2, r), true);
        poly(g, fv, ring(W, r, 2, -r), true);
        g.setLineDash([]);
      } else if (shape === 'box' || shape === 'slab') {
        const e = shape === 'slab' ? r * 3 : r;
        for (const z of [-r, r]) poly(g, fv, [[-e, -e, z], [e, -e, z], [e, e, z], [-e, e, z]].map((p) => transformPoint(W, p)), true);
      }
      // direction arrow for directional kinds
      const dirAxis = f.kind === 'wind' || f.kind === 'lineAttract' || f.kind === 'bend' || f.kind === 'twist' || f.kind === 'taper' || f.kind === 'twistString' ? [1, 0, 0]
        : f.kind === 'cone' || f.kind === 'tornado' || f.kind === 'swirl' ? [0, 0, 1] : null;
      const c = worldToCanvas(transformPoint(W, [0, 0, 0]), fv.vp, fv.size);
      if (dirAxis) poly(g, fv, [transformPoint(W, [0, 0, 0]), transformPoint(W, [dirAxis[0] * r * 0.5, dirAxis[1] * r * 0.5, dirAxis[2] * r * 0.5])]);
      if (c && c[2] >= fv.vp.camera.near) {
        g.beginPath();
        g.arc(c[0], c[1], 4 * d, 0, Math.PI * 2);
        g.fill();
        g.font = `${10 * d}px sans-serif`;
        g.fillText(`${KIND_LABEL[f.kind]}${f.carrier ? ' ⟿' : ''}`, c[0] + 7 * d, c[1] + 12 * d);
      }
    }
  }
  if (ui.showForces) drawInactiveForces(g, fv, scene, new Set(prepareForces(docStore.doc, scene).forces.map((f) => f.id)));
  if (ui.fieldDisplay !== 'off') drawField(g, fv, scene);
}

/** Forces not acting at this frame (disabled, outside their active range): a dim dashed ring, "(off)". */
function drawInactiveForces(g: G, fv: FrameView, scene: EvaluatedScene, acting: Set<string>) {
  const d = dpr();
  const sel = new Set(useEditor.getState().selection);
  for (const n of docStore.doc.nodes) {
    if (n.type !== 'force' || acting.has(n.id)) continue;
    const W = (scene.worldMatrices.get(n.id) as mat4) ?? (composeTransform(n.transform) as mat4);
    const r = Math.max(1e-3, Number(readForce(n, 'radius')) || 1);
    const a = sel.has(n.id) ? 0.6 : 0.25;
    g.strokeStyle = `rgba(160,160,170,${a})`;
    g.fillStyle = g.strokeStyle;
    g.lineWidth = d;
    g.setLineDash([2 * d, 4 * d]);
    poly(g, fv, ring(W, r, 2), true);
    g.setLineDash([]);
    const c = worldToCanvas(transformPoint(W, [0, 0, 0]), fv.vp, fv.size);
    if (c && c[2] >= fv.vp.camera.near) {
      g.beginPath();
      g.arc(c[0], c[1], 3 * d, 0, Math.PI * 2);
      g.stroke();
      g.font = `${10 * d}px sans-serif`;
      g.fillText(`${String(n.name ?? KIND_LABEL[String(readForce(n, 'kind')) as ForceKind] ?? 'Force')} (off)`, c[0] + 7 * d, c[1] + 12 * d);
    }
  }
}

function drawField(g: G, fv: FrameView, scene: EvaluatedScene) {
  const ui = useForcesUi.getState();
  const fields = listFields(docStore.doc);
  const f = fields.find((x) => x.id === ui.activeField) ?? (useEditor.getState().toolId === 'fieldPaint' ? fields[0] : undefined);
  if (!f) return;
  const W = (scene.worldMatrices.get(f.surface) as mat4) ?? mat4.create();
  const grid = fieldGridAt(docStore.doc, f, scene.time);
  const d = dpr();
  const n = 24;
  const len = Math.min(f.size[0], f.size[1]) / n;
  g.lineWidth = d;
  g.setLineDash([]);
  // outline
  g.strokeStyle = 'rgba(120,220,160,0.5)';
  const [hw, hh] = [f.size[0] / 2, f.size[1] / 2];
  poly(g, fv, [[-hw, -hh, 0], [hw, -hh, 0], [hw, hh, 0], [-hw, hh, 0]].map((p) => transformPoint(W, p as Vec3)), true);
  if (ui.fieldDisplay === 'arrows') {
    g.strokeStyle = 'rgba(120,220,160,0.85)';
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const gx = ((i + 0.5) / n) * (f.w - 1), gy = ((j + 0.5) / n) * (f.h - 1);
        const v = sampleGrid(grid, gx, gy);
        const m = Math.hypot(v[0], v[1]);
        if (m < 0.02) continue;
        const [x, y] = gridToLocal(f, gx, gy);
        const k = (len * 0.9 * Math.min(1, m)) / m;
        const tip: Vec3 = [x + v[0] * k, y + v[1] * k, 0];
        const back: Vec3 = [x - v[0] * k * 0.2, y - v[1] * k * 0.2, 0];
        const side: Vec3 = [-v[1] * k * 0.25, v[0] * k * 0.25, 0];
        poly(g, fv, [back, tip].map((p) => transformPoint(W, p)));
        poly(g, fv, [[tip[0] - v[0] * k * 0.35 + side[0], tip[1] - v[1] * k * 0.35 + side[1], 0], tip, [tip[0] - v[0] * k * 0.35 - side[0], tip[1] - v[1] * k * 0.35 - side[1], 0]].map((p) => transformPoint(W, p as Vec3)));
      }
    }
  } else {
    // animated streamlines: dashes travel along the flow
    g.strokeStyle = 'rgba(120,220,160,0.8)';
    g.setLineDash([6 * d, 10 * d]);
    g.lineDashOffset = -((performance.now() / 40) % 16) * d;
    const m = 14;
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < m; i++) {
        let gx = ((i + 0.5) / m) * (f.w - 1), gy = ((j + 0.5) / m) * (f.h - 1);
        const pts: Vec3[] = [];
        for (let s = 0; s < 24; s++) {
          const [x, y] = gridToLocal(f, gx, gy);
          pts.push(transformPoint(W, [x, y, 0]));
          const v = sampleGrid(grid, gx, gy);
          const l = Math.hypot(v[0], v[1]);
          if (l < 0.02) break;
          gx += (v[0] / l) * (f.w / 80);
          gy += (v[1] / l) * (f.h / 80);
        }
        if (pts.length > 2) poly(g, fv, pts);
      }
    }
    g.setLineDash([]);
  }
}
