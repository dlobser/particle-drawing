/**
 * Eraser (spec "brush" > eraser): whole stroke, cut (split and remove the covered part, channels kept on
 * both halves) or soft (lowers the opacity channel). Settings: Eraser panel / drawing prefs. The pen's
 * eraser end does the same while the brush is active (brush.tool.ts -> drawing/eraserSession.ts).
 */
import { drawEraserCursor, eraserCancel, eraserDown, eraserMove, eraserUp } from '../drawing/eraserSession';
import { registerTool } from './registry';

registerTool({
  id: 'eraser',
  label: 'Eraser',
  icon: '⌫',
  shortcut: 'K',
  cursor: 'none',
  order: 12,
  workspaces: ['draw', 'edit'],
  onPointerDown(e, ctx) {
    if (e.button !== 0 && e.button !== 5) return;
    eraserDown(e, ctx);
  },
  onPointerMove(e, ctx) {
    eraserMove(e, ctx);
  },
  onPointerUp(e, ctx) {
    eraserUp(e, ctx);
  },
  onCancel(ctx) {
    eraserCancel(ctx);
  },
  drawOverlay(g, _ctx, pointer) {
    drawEraserCursor(g, pointer);
  },
});
