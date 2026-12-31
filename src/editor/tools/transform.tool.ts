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
import { armDirectDrag, coalesce, directDragArmed, disarmDirectDrag, dropCoalesced, flushCoalesced, maybeStartDirectDrag } from '../gizmo/directDrag';
import { selectionGizmo, setGizmoMode, useGizmoSettings } from '../gizmo/selectionGizmo';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { selectableId } from '../comps/pick';
import { currentScene } from '../viewport3d/sceneCache';
import { registerTool, type ToolContext } from './registry';

let removeKeys: (() => void) | null = null;
let clickedSelected: Id | null = null;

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

/** Pixel tolerance for picking thin lines (device px). */
export const PICK_TOLERANCE_PX = 10;

/** Node locator, else stroke under the pointer (strokes shown on the current frame only). */
export function pickAt(ctx: ToolContext, x: number, y: number): Id | null {
  const nodeId = pickNodeAt(ctx, x, y);
  const isSurface = !!nodeId && docStore.doc.nodes.find((n) => n.id === nodeId)?.type === 'surface';
  if (nodeId && !isSurface) return nodeId;
  // strokes win over a surface's origin locator (the Home Plane origin sits under most drawings)
  // a stroke drawn by a clip selects the clip (comps/pick.ts)
  return selectableId(ctx.engine?.pickStroke(x, y, PICK_TOLERANCE_PX * (window.devicePixelRatio || 1))) ?? nodeId;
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
      dropCoalesced();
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
      disarmDirectDrag();
      const mods = { shift: e.shiftKey, snap: e.ctrlKey || e.metaKey, middle: e.button === 1 };
      if (mode) {
        selectionGizmo.mode = mode;
        if (selectionGizmo.pointerDown(x, y, view(ctx), mods)) return;
      }
      if (e.button !== 0) return;
      const id = pickAt(ctx, x, y);
      const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey;
      clickedSelected = null;
      // press on a selected object and drag: move it (and the rest of the selection) directly
      if (id && plain && mode && useEditor.getState().selection.includes(id)) clickedSelected = id;
      else select(e, id);
      if (id && plain && mode) armDirectDrag(x, y, view(ctx), { snap: false });
      ctx.requestRender();
    },
    onPointerMove(e, ctx) {
      const [x, y] = ctx.toCanvasPx(e);
      const mods = { shift: e.shiftKey, snap: e.ctrlKey || e.metaKey };
      if (!selectionGizmo.dragging && e.buttons & 1 && maybeStartDirectDrag(x, y)) ctx.requestRender();
      if (selectionGizmo.dragging) {
        const v = view(ctx);
        coalesce(() => selectionGizmo.pointerMove(x, y, v, mods));
        ctx.requestRender();
      } else if (mode && selectionGizmo.hoverAt(x, y, view(ctx))) ctx.requestRender();
    },
    onPointerUp(_e, ctx) {
      // a click (no drag) on an already selected object selects just that object
      if (clickedSelected && directDragArmed()) useEditor.getState().setSelection([clickedSelected]);
      clickedSelected = null;
      disarmDirectDrag();
      flushCoalesced();
      selectionGizmo.pointerUp();
      ctx.requestRender();
    },
    onCancel(ctx) {
      disarmDirectDrag();
      dropCoalesced();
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
