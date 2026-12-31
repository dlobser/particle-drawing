/**
 * Force placer (spec "forces"): click empty space to place a force of the chosen type (Forces panel)
 * on the active surface; click a force's centre to select it and drag to move it (keeps its owner
 * space: a local force moves in its group's/surface's/stroke's space). After "Bind To..." in the
 * Forces panel the next click on a stroke binds that force to the stroke's draw-on head.
 * Scroll-free radius: Alt+drag on a force changes its radius.
 */
import { mat4 } from 'gl-matrix';
import { setProperty, type Id } from '../../core';
import { worldToCanvas } from '../../engine/camera';
import { prepareForces } from '../../engine/forces/prepare';
import { transformPoint } from '../../engine/scene/xform';
import { addForce, bindForceTo } from '../forces/commands';
import { useForcesUi } from '../forces/state';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { strokeOnly } from '../comps/pick';
import { currentScene } from '../viewport3d/sceneCache';
import { registerTool, type ToolContext } from './registry';

let drag: { id: Id; parentInv: mat4; radius?: { start: number; px: number } } | null = null;

function worldOnSurface(ctx: ToolContext, px: number, py: number): [number, number, number] | null {
  const hit = ctx.hitSurface(px, py);
  if (!hit) return null;
  const w = (currentScene().worldMatrices.get(hit.surfaceId) as mat4) ?? mat4.create();
  return transformPoint(w, hit.local) as [number, number, number];
}

function forceAt(ctx: ToolContext, px: number, py: number): Id | null {
  const fv = ctx.frameView();
  const frame = prepareForces(docStore.doc, currentScene());
  let best: Id | null = null, bestD = 12 * (globalThis.devicePixelRatio || 1);
  for (const f of frame.forces) {
    const c = worldToCanvas(transformPoint(f.world, [0, 0, 0]), fv.vp, fv.size);
    if (!c) continue;
    const dd = Math.hypot(c[0] - px, c[1] - py);
    if (dd < bestD) {
      bestD = dd;
      best = f.id;
    }
  }
  // disabled forces are not in the frame: fall back to their node position
  return best;
}

function ownerInverse(id: Id): mat4 {
  const n = docStore.doc.nodes.find((x) => x.id === id);
  const scene = currentScene();
  const at = n?.attach as { stroke?: Id } | undefined;
  const W = at?.stroke ? (scene.strokes.find((s) => s.stroke.id === at.stroke)?.model as mat4) : n?.parent ? (scene.worldMatrices.get(n.parent) as mat4) : undefined;
  return mat4.invert(mat4.create(), W ?? mat4.create()) ?? mat4.create();
}

registerTool({
  dynamic: 'forces',
  id: 'force',
  label: 'Force',
  icon: '✺',
  shortcut: 'Shift+F',
  cursor: 'crosshair',
  order: 60,
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const [px, py] = ctx.toCanvasPx(e);
    const ui = useForcesUi.getState();
    if (ui.bindPick) {
      const sid = strokeOnly(ctx.engine?.pickStroke(px, py)); // a clip's drawing cannot carry a force
      if (sid) {
        bindForceTo(ui.bindPick, sid);
        useEditor.getState().setStatus?.({});
        useEditor.setState({ message: 'Force bound to the stroke head' });
      }
      ui.set({ bindPick: null });
      return;
    }
    const hitId = forceAt(ctx, px, py);
    if (hitId) {
      useEditor.getState().setSelection([hitId]);
      const n = docStore.doc.nodes.find((x) => x.id === hitId);
      docStore.beginGesture(e.altKey ? 'Force radius' : 'Move force');
      drag = { id: hitId, parentInv: ownerInverse(hitId), radius: e.altKey ? { start: Number(n?.radius ?? 600), px } : undefined };
      requestRender();
      return;
    }
    const w = worldOnSurface(ctx, px, py);
    if (!w) return;
    addForce(ui.addKind, w);
  },
  onPointerMove(e, ctx) {
    if (!drag || !(e.buttons & 1)) return;
    const [px, py] = ctx.toCanvasPx(e);
    if (drag.radius) {
      const r = Math.max(1, drag.radius.start + (px - drag.radius.px) / Math.max(ctx.pxPerUnit(), 1e-6));
      docStore.execute(setProperty(drag.id, 'radius', Math.round(r * 10) / 10, 'Force radius'));
      requestRender();
      return;
    }
    const w = worldOnSurface(ctx, px, py);
    if (!w) return;
    const n = docStore.doc.nodes.find((x) => x.id === drag!.id);
    if (!n) return;
    const t = transformPoint(drag.parentInv, w);
    docStore.execute(setProperty(drag.id, 'transform', { ...n.transform, t: [t[0], t[1], n.transform.t[2]] }, 'Move force'));
    requestRender();
  },
  onPointerUp() {
    if (!drag) return;
    drag = null;
    docStore.endGesture();
  },
  onCancel() {
    if (drag) docStore.cancelGesture();
    drag = null;
    useForcesUi.getState().set({ bindPick: null });
  },
  drawOverlay(g, _ctx, pointer) {
    const ui = useForcesUi.getState();
    if (!pointer) return;
    const d = globalThis.devicePixelRatio || 1;
    g.fillStyle = 'rgba(190,120,255,0.95)';
    g.font = `${11 * d}px sans-serif`;
    g.fillText(ui.bindPick ? 'Click a stroke to bind the force to its head' : `+ ${ui.addKind}`, pointer[0] + 12 * d, pointer[1] - 8 * d);
  },
});
