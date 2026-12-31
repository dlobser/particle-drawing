/**
 * Select strokes by clicking them (analytic picking against the strokes shown on the current
 * frame, with a forgiving pixel tolerance for thin particle lines). Shift adds, Ctrl removes.
 * Press on a selected stroke and drag to move the selection directly (one undo step).
 * Press on empty canvas and drag: box (marquee) select of the strokes the box touches among those
 * shown on the current frame (Shift adds, Ctrl removes); a click on empty canvas clears.
 */
import type { Id } from '../../core';
import { sceneNow } from '../edit/view';
import { combineSelection, normRect, outlineHitsRect, type MarqueeMode } from './marquee';
import { armDirectDrag, coalesce, directDragArmed, disarmDirectDrag, dropCoalesced, flushCoalesced, maybeStartDirectDrag } from '../gizmo/directDrag';
import { selectionGizmo } from '../gizmo/selectionGizmo';
import { selectableId } from '../comps/pick';
import { useEditor } from '../state/editorStore';
import { registerTool, type ToolContext } from './registry';
import { PICK_TOLERANCE_PX } from './transform.tool';

let clickedSelected: Id | null = null;
let marquee: { x0: number; y0: number; x1: number; y1: number; mode: MarqueeMode; base: Id[] } | null = null;

const dprNow = () => window.devicePixelRatio || 1;
const marqueeMoved = (m: NonNullable<typeof marquee>) => Math.hypot(m.x1 - m.x0, m.y1 - m.y0) > 3 * dprNow();

/** Strokes on the current frame whose projected outline the marquee touches. */
function marqueeHits(m: NonNullable<typeof marquee>, ctx: ToolContext): Id[] {
  const r = normRect(m.x0, m.y0, m.x1, m.y1);
  const hits: Id[] = [];
  for (const es of sceneNow().scene.strokes) {
    const o = ctx.engine?.strokeOutline(es.stroke.id);
    if (o && outlineHitsRect(o, r)) hits.push(selectableId(es.stroke.id)!);
  }
  // clips of the open comp: what they drew in the last frame (engine clipOutlines)
  for (const ec of sceneNow().scene.clips ?? []) {
    if (ctx.engine?.clipOutlines(ec.clip.id).some((o) => outlineHitsRect(o, r))) hits.push(ec.clip.id);
  }
  return [...new Set(hits)];
}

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
    marquee = null;
    if (e.button !== 0) return;
    const [x, y] = ctx.toCanvasPx(e);
    // a stroke drawn by a clip selects the clip (comps/pick.ts)
    const id = selectableId(ctx.engine?.pickStroke(x, y, PICK_TOLERANCE_PX * (window.devicePixelRatio || 1)));
    const st = useEditor.getState();
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey;
    if (id && plain && st.selection.includes(id)) clickedSelected = id;
    else if (!id) {
      // empty canvas: start a box; a plain click (no drag) clears on release
      const mode: MarqueeMode = e.shiftKey ? 'add' : e.ctrlKey || e.metaKey ? 'remove' : 'replace';
      marquee = { x0: x, y0: y, x1: x, y1: y, mode, base: st.selection };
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
    if (marquee) {
      marquee.x1 = x;
      marquee.y1 = y;
      if (marqueeMoved(marquee)) useEditor.getState().setSelection(combineSelection(marquee.base, marqueeHits(marquee, ctx), marquee.mode));
      ctx.requestRender();
      return;
    }
    if (!selectionGizmo.dragging && !maybeStartDirectDrag(x, y)) return;
    const fv = ctx.frameView();
    const v = { vp: fv.vp, size: fv.size };
    coalesce(() => selectionGizmo.pointerMove(x, y, v, { shift: e.shiftKey }));
    ctx.requestRender();
  },
  onPointerUp(_e, ctx) {
    if (marquee) {
      if (marqueeMoved(marquee)) useEditor.getState().setSelection(combineSelection(marquee.base, marqueeHits(marquee, ctx), marquee.mode));
      marquee = null;
      ctx.requestRender();
      return;
    }
    if (clickedSelected && directDragArmed()) useEditor.getState().setSelection([clickedSelected]);
    clickedSelected = null;
    disarmDirectDrag();
    flushCoalesced();
    selectionGizmo.pointerUp();
    ctx.requestRender();
  },
  onCancel(ctx) {
    if (marquee) useEditor.getState().setSelection(marquee.base);
    marquee = null;
    clickedSelected = null;
    disarmDirectDrag();
    dropCoalesced();
    selectionGizmo.cancel();
    ctx.requestRender();
  },
  drawOverlay(g) {
    if (!marquee || !marqueeMoved(marquee)) return;
    const s = dprNow();
    const r = normRect(marquee.x0, marquee.y0, marquee.x1, marquee.y1);
    g.save();
    g.fillStyle = marquee.mode === 'remove' ? 'rgba(255,90,79,0.08)' : 'rgba(40,150,255,0.08)';
    g.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    g.strokeStyle = marquee.mode === 'remove' ? 'rgba(255,90,79,0.9)' : 'rgba(40,150,255,0.9)';
    g.lineWidth = s;
    g.setLineDash([4 * s, 3 * s]);
    g.strokeRect(r.x0 + 0.5, r.y0 + 0.5, r.x1 - r.x0, r.y1 - r.y0);
    g.restore();
  },
});
