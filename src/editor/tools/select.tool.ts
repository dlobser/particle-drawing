/** Select strokes by clicking them (analytic picking against the baked curves). Shift adds, Ctrl removes. */
import { useEditor } from '../state/editorStore';
import { registerTool } from './registry';

registerTool({
  id: 'select',
  label: 'Select stroke',
  icon: '➤',
  shortcut: 'V',
  cursor: 'default',
  order: 20,
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const [x, y] = ctx.toCanvasPx(e);
    const id = ctx.engine?.pickStroke(x, y, 8 * (window.devicePixelRatio || 1)) ?? null;
    const st = useEditor.getState();
    if (!id) {
      if (!e.shiftKey && !e.ctrlKey) st.setSelection([]);
    } else if (e.ctrlKey || e.metaKey) st.setSelection(st.selection.filter((s) => s !== id));
    else if (e.shiftKey) st.setSelection(st.selection.includes(id) ? st.selection : [...st.selection, id]);
    else st.setSelection([id]);
    ctx.requestRender();
  },
});
