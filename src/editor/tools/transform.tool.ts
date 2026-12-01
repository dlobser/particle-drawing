/**
 * Transform tools (Maya conventions): W move, E rotate, R scale, Y universal, Q select only.
 * They drive the shared selection manipulator (src/editor/gizmo). Clicking off the handles picks a
 * stroke or a node locator; Shift adds, Ctrl removes. Hold D to edit the pivot, Ctrl snaps,
 * Shift constrains, middle-drag drags the last used axis, Escape cancels a drag.
 */
import type { Id } from '../../core';
import { worldToCanvas } from '../../engine/camera';
import { getTranslation } from '../../engine/scene/xform';
import type { GizmoMode } from '../gizmo/Gizmo';
import { selectionGizmo, setGizmoMode, useGizmoSettings } from '../gizmo/selectionGizmo';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import { registerTool, type ToolContext } from './registry';

let removeKeys: (() => void) | null = null;

function view(ctx: ToolContext) {
  const fv = ctx.frameView();
  return { vp: fv.vp, size: fv.size };
}

/** Node whose locator (world origin) is under the pointer. */
export function pickNodeAt(ctx: ToolContext, px: number, py: number, tolPx = 10): Id | null {
  const fv = ctx.frameView();
  const scene = currentScene();
  let best: Id | null = null, bestD = tolPx * (window.devicePixelRatio || 1);
  for (const n of docStore.doc.nodes) {
    if (n.visible === false) continue;
    const w = scene.worldMatrices.get(n.id);
    if (!w) continue;
    const c = worldToCanvas(getTranslation(w), fv.vp, fv.size);
    if (!c || c[2] < fv.vp.camera.near * 1.01) continue;
    const d = Math.hypot(c[0] - px, c[1] - py);
    if (d < bestD) {
      bestD = d;
      best = n.id;
    }
  }
  return best;
}

function select(e: PointerEvent, id: Id | null) {
  const st = useEditor.getState();
  if (!id) {
    if (!e.shiftKey && !e.ctrlKey) st.setSelection([]);
  } else if (e.ctrlKey || e.metaKey) st.setSelection(st.selection.filter((s) => s !== id));
  else if (e.shiftKey) st.setSelection(st.selection.includes(id) ? st.selection : [...st.selection, id]);
  else st.setSelection([id]);
}

function installPivotKey(ctx: ToolContext) {
  const down = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && selectionGizmo.dragging) {
      selectionGizmo.cancel();
      ctx.requestRender();
    }
    if ((e.key === 'd' || e.key === 'D') && !e.repeat && !(e.target as HTMLElement | null)?.closest?.('input,textarea,select')) {
      useGizmoSettings.setState({ pivotEdit: true });
    }
  };
  const up = (e: KeyboardEvent) => {
    if (e.key === 'd' || e.key === 'D') useGizmoSettings.setState({ pivotEdit: false });
  };
  const blur = () => useGizmoSettings.setState({ pivotEdit: false });
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}

function makeTool(id: string, label: string, icon: string, shortcut: string, mode: GizmoMode | null, order: number) {
  registerTool({
    id,
    label,
    icon,
    shortcut,
    cursor: 'default',
    order,
    onActivate(ctx) {
      if (mode) setGizmoMode(mode);
      removeKeys?.();
      removeKeys = installPivotKey(ctx);
    },
    onDeactivate() {
      removeKeys?.();
      removeKeys = null;
      useGizmoSettings.setState({ pivotEdit: false });
    },
    onPointerDown(e, ctx) {
      const [x, y] = ctx.toCanvasPx(e);
      if (mode) {
        selectionGizmo.mode = mode;
        if (selectionGizmo.pointerDown(x, y, view(ctx), { shift: e.shiftKey, snap: e.ctrlKey || e.metaKey, middle: e.button === 1 })) return;
      }
      if (e.button !== 0) return;
      const nodeId = pickNodeAt(ctx, x, y);
      const strokeId = nodeId ? null : (ctx.engine?.pickStroke(x, y, 8 * (window.devicePixelRatio || 1)) ?? null);
      select(e, nodeId ?? strokeId);
      ctx.requestRender();
    },
    onPointerMove(e, ctx) {
      const [x, y] = ctx.toCanvasPx(e);
      if (selectionGizmo.dragging) {
        selectionGizmo.pointerMove(x, y, view(ctx), { shift: e.shiftKey, snap: e.ctrlKey || e.metaKey });
        ctx.requestRender();
      } else if (mode && selectionGizmo.hoverAt(x, y, view(ctx))) ctx.requestRender();
    },
    onPointerUp(_e, ctx) {
      selectionGizmo.pointerUp();
      ctx.requestRender();
    },
    onCancel(ctx) {
      selectionGizmo.cancel();
      ctx.requestRender();
    },
    drawOverlay(g, ctx) {
      if (!mode) return;
      selectionGizmo.mode = mode;
      selectionGizmo.draw(g, view(ctx));
    },
  });
}

makeTool('pick', 'Select only', '↖', 'Q', null, 21);
makeTool('move', 'Move', '✥', 'W', 'move', 22);
makeTool('rotate', 'Rotate', '↻', 'E', 'rotate', 23);
makeTool('scale', 'Scale', '⤢', 'R', 'scale', 24);
makeTool('universal', 'Universal manipulator', '✣', 'Y', 'universal', 25);
