/**
 * Fill tool (G, paint bucket): click inside a closed stroke to fill the innermost stroke around the point
 * with the ink colour and the fill Look (Fill panel); strokes it encloses stay empty as holes (option).
 * Click an existing fill to select it; Shift+click gives it the current colour and fill Look.
 * Open strokes count as closed by a straight line between their ends (editor/fill/ops.ts bucketAt).
 */
import '../fill/brushFill';
import { bucketAt } from '../fill/ops';
import { registerTool } from './registry';

registerTool({
  id: 'fill',
  label: 'Fill',
  icon: '▰',
  shortcut: 'G',
  cursor: 'crosshair',
  order: 16,
  workspaces: ['draw', 'edit', 'animate'],
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const [x, y] = ctx.toCanvasPx(e);
    bucketAt(x, y, { shift: e.shiftKey });
    ctx.requestRender();
  },
});
