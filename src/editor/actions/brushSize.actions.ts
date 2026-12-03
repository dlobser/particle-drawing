/**
 * [ / ] : smaller / larger brush (key repeat steps while held). Acts on the eraser radius while the
 * eraser is active and on the smear radius while the smear tool is, else on the brush width.
 * (View rotation, which these keys used to do, moved to Ctrl+[ / Ctrl+], view.actions.ts.)
 */
import { flashSize, stepSize } from '../drawing/brushSize';
import { useDrawing } from '../drawing/drawingState';
import { useSmear } from '../smear/state';
import { useEditor } from '../state/editorStore';
import { registerActions } from './registry';

const fmt = (v: number) => (v < 10 ? v.toFixed(1) : String(Math.round(v)));

export function stepBrushSize(dir: 1 | -1): void {
  const ed = useEditor.getState();
  let msg: string;
  let label: string;
  if (ed.toolId === 'eraser') {
    const d = useDrawing.getState();
    const v = stepSize(d.eraserSize, dir, 1, 500);
    d.set({ eraserSize: v });
    label = `${fmt(v * 2)} px`;
    msg = `Eraser size ${fmt(v)} px (radius)`;
  } else if (ed.toolId === 'smear') {
    const s = useSmear.getState();
    // radius 0 means "half the brush width": step from that effective value
    const cur = s.radius > 0 ? s.radius : Math.max(1, ed.brush.width / 2);
    const v = stepSize(cur, dir, 0.5, 2000);
    s.set({ radius: v });
    label = `⌀ ${fmt(v * 2)}`;
    msg = `Smear radius ${fmt(v)}`;
  } else {
    const v = stepSize(ed.brush.width, dir, 0.1, 500);
    ed.setBrush({ width: v });
    label = `${fmt(v)}`;
    msg = `Brush width ${fmt(v)} units`;
  }
  useEditor.setState({ message: msg });
  flashSize(label);
}

registerActions([
  { id: 'brush.sizeDown', label: 'Smaller brush', menu: 'Stroke', group: 'brushsize', order: 85, shortcut: '[', run: () => stepBrushSize(-1) },
  { id: 'brush.sizeUp', label: 'Larger brush', menu: 'Stroke', group: 'brushsize', order: 86, shortcut: ']', run: () => stepBrushSize(1) },
]);
