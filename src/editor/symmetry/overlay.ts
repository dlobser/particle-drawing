/** Viewport guides: symmetry frames as axis lines and a centre mark (never rendered). */
import { mat4, vec3 } from 'gl-matrix';
import type { Id, Stroke } from '../../core';
import { worldToCanvas } from '../../engine/camera';
import { symmetryStack, type SymmetryEffect } from '../../engine/modifiers/symmetry.mod';
import { useEditor } from '../state/editorStore';
import { activeSurfaceId, docStore } from '../state/session';
import type { ToolContext } from '../tools/registry';
import { sceneNow } from '../edit/view';
import { helperShown } from '../viewport3d/helpers';
import { useSymmetryUi } from './state';

function drawFrame(g: CanvasRenderingContext2D, ctx: ToolContext, world: mat4, effects: SymmetryEffect[], alpha: number) {
  const fv = ctx.frameView();
  const s = window.devicePixelRatio || 1;
  const o = vec3.transformMat4(vec3.create(), [0, 0, 0], world);
  const c = worldToCanvas([o[0], o[1], o[2]], fv.vp, fv.size);
  if (!c) return;
  const reach = Math.max(fv.size.canvasW, fv.size.canvasH);
  const line = (dir: [number, number, number], color: string, dash = false) => {
    const p = vec3.transformMat4(vec3.create(), dir, world);
    const q = worldToCanvas([p[0], p[1], p[2]], fv.vp, fv.size);
    if (!q) return;
    const dx = q[0] - c[0], dy = q[1] - c[1];
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) return;
    g.strokeStyle = color;
    g.setLineDash(dash ? [6 * s, 4 * s] : []);
    g.beginPath();
    g.moveTo(c[0] - (dx / l) * reach, c[1] - (dy / l) * reach);
    g.lineTo(c[0] + (dx / l) * reach, c[1] + (dy / l) * reach);
    g.stroke();
  };
  g.save();
  g.globalAlpha = alpha;
  g.lineWidth = s;
  for (const e of effects) {
    if (e.enabled === false) continue;
    if (e.type === 'mirror') {
      // the mirror line is where the plane meets the page: x-mirror -> the Y axis
      const across = e.across ?? 'x';
      if (across === 'x' || across === 'xy') line([0, 100, 0], 'rgba(60,200,120,0.8)', true);
      if (across === 'y' || across === 'xy') line([100, 0, 0], 'rgba(230,80,80,0.8)', true);
    } else {
      const n = Math.max(1, Math.min(128, Math.floor(e.count ?? 6)));
      const axis = e.axis ?? 'z';
      if (axis === 'z') {
        const arc = ((e.arc ?? 360) * Math.PI) / 180;
        const step = (e.arc ?? 360) >= 360 ? (Math.PI * 2) / n : n > 1 ? arc / (n - 1) : 0;
        for (let k = 0; k < Math.min(n, 64); k++) {
          const p = vec3.transformMat4(vec3.create(), [Math.cos(k * step) * 100, Math.sin(k * step) * 100, 0], world);
          const q = worldToCanvas([p[0], p[1], p[2]], fv.vp, fv.size);
          if (!q) continue;
          const dx = q[0] - c[0], dy = q[1] - c[1], l = Math.hypot(dx, dy) || 1;
          g.strokeStyle = 'rgba(120,120,255,0.55)';
          g.beginPath();
          g.moveTo(c[0], c[1]);
          g.lineTo(c[0] + (dx / l) * reach, c[1] + (dy / l) * reach);
          g.stroke();
        }
      } else line(axis === 'x' ? [100, 0, 0] : axis === 'y' ? [0, 100, 0] : (axis.map((v) => v * 100) as [number, number, number]), 'rgba(120,120,255,0.8)');
    }
  }
  g.setLineDash([]);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.fillStyle = 'rgba(40,40,40,0.9)';
  g.beginPath();
  g.arc(c[0], c[1], 5 * s, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.restore();
}

/** Guides for live symmetry (when on) and for the selected strokes' stacks. */
export function drawSymmetryGuides(g: CanvasRenderingContext2D, ctx: ToolContext) {
  if (!helperShown('symmetry')) return;
  const { scene } = sceneNow();
  const doc = docStore.doc;
  const surfaceWorld = (id: Id | undefined) => (id && scene.worldMatrices.get(id)) || mat4.create();
  const frameOf = (e: SymmetryEffect, surface: Id | undefined) => (e.frame && scene.worldMatrices.get(e.frame)) || surfaceWorld(surface);
  const ui = useSymmetryUi.getState();
  if (ui.live) for (const e of ui.stack) drawFrame(g, ctx, frameOf(e, activeSurfaceId()), [e], 0.9);
  const seen = new Set<string>();
  for (const id of useEditor.getState().selection) {
    const s = doc.strokes.find((x) => x.id === id) as Stroke | undefined;
    if (!s) continue;
    for (const e of symmetryStack(s, (nid) => scene.nodes.get(nid))) {
      const key = `${e.frame ?? s.surface}|${e.type}|${e.across ?? ''}|${e.count ?? ''}|${String(e.axis ?? '')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      drawFrame(g, ctx, frameOf(e, s.surface), [e], 0.6);
    }
  }
}
