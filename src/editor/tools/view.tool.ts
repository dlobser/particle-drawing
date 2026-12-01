/** View navigation tools: hand (pan) and rotate view. They change the view only, never the camera. */
import { rotateViewAt } from '../../engine/camera';
import { useEditor } from '../state/editorStore';
import { registerTool } from './registry';

let drag: { x: number; y: number; angle?: number } | null = null;

registerTool({
  id: 'hand',
  label: 'Pan view',
  icon: '✋',
  shortcut: 'H',
  cursor: 'grab',
  order: 90,
  onPointerDown(e, ctx) {
    const [x, y] = ctx.toCanvasPx(e);
    drag = { x, y };
  },
  onPointerMove(e, ctx) {
    if (!drag || !e.buttons) return;
    const [x, y] = ctx.toCanvasPx(e);
    const dx = x - drag.x, dy = y - drag.y;
    drag = { x, y };
    useEditor.getState().setView((v) => ({ ...v, panX: v.panX + dx, panY: v.panY + dy }));
    ctx.requestRender();
  },
  onPointerUp() {
    drag = null;
  },
});

registerTool({
  id: 'rotate-view',
  label: 'Rotate view',
  icon: '⟳',
  cursor: 'ew-resize',
  order: 91,
  onPointerDown(e, ctx) {
    const [x, y] = ctx.toCanvasPx(e);
    const c = ctx.canvas;
    drag = { x, y, angle: Math.atan2(y - c.height / 2, x - c.width / 2) };
  },
  onPointerMove(e, ctx) {
    if (!drag || !e.buttons) return;
    const [x, y] = ctx.toCanvasPx(e);
    const c = ctx.canvas;
    const a = Math.atan2(y - c.height / 2, x - c.width / 2);
    const delta = -(a - (drag.angle ?? a));
    drag = { x, y, angle: a };
    const size = ctx.frameView().size;
    useEditor.getState().setView((v) => rotateViewAt(v, delta, c.width / 2, c.height / 2, size));
    ctx.requestRender();
  },
  onPointerUp() {
    drag = null;
  },
});
