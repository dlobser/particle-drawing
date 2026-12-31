/**
 * Eyedropper (I): click or drag to set the ink colour from the rendered view. Ctrl+click (or the
 * "Stroke colour" option) takes the picked stroke's stored base colour instead.
 */
import type { RGBA } from '../../core';
import { pickedStroke } from '../comps/pick';
import { addRecent, inkColor, setInk } from '../drawing/colorOps';
import { useDrawing } from '../drawing/drawingState';
import { sampleRenderedPixel } from '../drawing/sampleView';
import { useEditor } from '../state/editorStore';
import { registerTool, type ToolContext } from './registry';

let down: number | null = null;
let preview: RGBA | null = null;

async function sample(e: PointerEvent, ctx: ToolContext, final: boolean) {
  const engine = ctx.engine;
  if (!engine) return;
  const [x, y] = ctx.toCanvasPx(e);
  const fromStroke = e.ctrlKey || e.metaKey || useDrawing.getState().eyedropperSource === 'stroke';
  let c: RGBA | null = null;
  if (fromStroke) {
    // a clip's drawing picks as the clip: read the source stroke of the instance hit (render clips: none)
    const hit = engine.pickAt(x, y, 8);
    const s = pickedStroke(hit?.kind === 'clip' ? hit.strokeId : hit?.id, ctx.store.doc);
    if (s) c = [...s.color] as RGBA;
    else useEditor.setState({ message: 'Eyedropper: no stroke here' });
  } else c = await sampleRenderedPixel(engine, x, y);
  if (!c) {
    if (final) addRecent(inkColor()); // last sample still in flight: keep what the drag set
    return;
  }
  preview = c;
  setInk(c, final);
  ctx.requestRender();
}

registerTool({
  id: 'eyedropper',
  label: 'Eyedropper',
  icon: '⊙',
  shortcut: 'I',
  cursor: 'crosshair',
  order: 14,
  workspaces: ['draw', 'edit'],
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    down = e.pointerId;
    void sample(e, ctx, false);
  },
  onPointerMove(e, ctx) {
    if (down !== e.pointerId) return;
    void sample(e, ctx, false);
  },
  onPointerUp(e, ctx) {
    if (down !== e.pointerId) return;
    down = null;
    void sample(e, ctx, true);
  },
  onCancel() {
    down = null;
  },
  drawOverlay(g, _ctx, pointer) {
    if (!pointer) return;
    const c = down !== null && preview ? preview : useEditor.getState().brush.color;
    const r = 14 * (window.devicePixelRatio || 1);
    g.save();
    g.lineWidth = 4 * (window.devicePixelRatio || 1);
    g.strokeStyle = `rgb(${c.slice(0, 3).map((v) => Math.round(v * 255)).join(',')})`;
    g.beginPath();
    g.arc(pointer[0], pointer[1], r, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.beginPath();
    g.arc(pointer[0], pointer[1], r + 2 * (window.devicePixelRatio || 1), 0, Math.PI * 2);
    g.stroke();
    g.restore();
  },
});
