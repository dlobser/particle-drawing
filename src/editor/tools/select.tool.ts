/**
 * Select strokes by clicking them (analytic picking against the strokes shown on the current
 * frame, with a forgiving pixel tolerance for thin particle lines). Shift adds, Ctrl removes.
 * Press on a selected stroke and drag to move the selection directly (one undo step).
 */
import type { Id } from '../../core';
import { armDirectDrag, coalesce, directDragArmed, disarmDirectDrag, dropCoalesced, flushCoalesced, maybeStartDirectDrag } from '../gizmo/directDrag';
import { selectionGizmo } from '../gizmo/selectionGizmo';
import { useEditor } from '../state/editorStore';
import { registerTool } from './registry';
import { PICK_TOLERANCE_PX } from './transform.tool';

let clickedSelected: Id | null = null;

registerTool({
  id: 'select',
  label: 'Select stroke',
  icon: '➤',
  shortcut: 'V',
  cursor: 'default',
  order: 20,
  onPointerDown(e, ctx) {
    disarmDirectDrag();
    clickedSelected = null;
    if (e.button !== 0) return;
    const [x, y] = ctx.toCanvasPx(e);
    const id = ctx.engine?.pickStroke(x, y, PICK_TOLERANCE_PX * (window.devicePixelRatio || 1)) ?? null;
    const st = useEditor.getState();
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey;
    if (id && plain && st.selection.includes(id)) clickedSelected = id;
    else if (!id) {
      if (plain) st.setSelection([]);
    } else if (e.ctrlKey || e.metaKey) st.setSelection(st.selection.filter((s) => s !== id));
    else if (e.shiftKey) st.setSelection(st.selection.includes(id) ? st.selection : [...st.selection, id]);
    else st.setSelection([id]);
    if (id && plain) {
      const fv = ctx.frameView();
      armDirectDrag(x, y, { vp: fv.vp, size: fv.size });
    }
    ctx.requestRender();
  },
  onPointerMove(e, ctx) {
    if (!(e.buttons & 1)) return;
    const [x, y] = ctx.toCanvasPx(e);
    if (!selectionGizmo.dragging && !maybeStartDirectDrag(x, y)) return;
    const fv = ctx.frameView();
    const v = { vp: fv.vp, size: fv.size };
    coalesce(() => selectionGizmo.pointerMove(x, y, v, { shift: e.shiftKey }));
    ctx.requestRender();
  },
  onPointerUp(_e, ctx) {
    if (clickedSelected && directDragArmed()) useEditor.getState().setSelection([clickedSelected]);
    clickedSelected = null;
    disarmDirectDrag();
    flushCoalesced();
    selectionGizmo.pointerUp();
    ctx.requestRender();
  },
  onCancel(ctx) {
    clickedSelected = null;
    disarmDirectDrag();
    dropCoalesced();
    selectionGizmo.cancel();
    ctx.requestRender();
  },
});
