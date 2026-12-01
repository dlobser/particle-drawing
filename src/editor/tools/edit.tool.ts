/**
 * Edit tool (A): stroke and point selection levels (F8 toggles), box/lasso, point and handle
 * dragging, NURBS CVs / edit points, width handles, soft selection, and the shared manipulator for
 * the selection. While it is active W/E/R/Y switch the manipulator mode and D + click sets the pivot.
 * Logic lives in src/editor/edit/editTool.ts.
 */
import * as edit from '../edit/editTool';
import { useEditState } from '../edit/editState';
import { registerTool } from './registry';

let removeKeys: (() => void) | null = null;

function installKeys(requestRender: () => void) {
  const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement | null)?.closest?.('input,textarea,select,[contenteditable]');
  const down = (e: KeyboardEvent) => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const modes: Record<string, 'move' | 'rotate' | 'scale' | 'universal'> = { w: 'move', e: 'rotate', r: 'scale', y: 'universal' };
    if (modes[k]) {
      useEditState.getState().patch({ transformMode: modes[k] });
      e.preventDefault();
      e.stopPropagation();
      requestRender();
    } else if (k === 'd') {
      edit.keys.d = true;
    }
  };
  const up = (e: KeyboardEvent) => {
    if (e.key.toLowerCase() === 'd') edit.keys.d = false;
  };
  const blur = () => (edit.keys.d = false);
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', up, true);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down, true);
    window.removeEventListener('keyup', up, true);
    window.removeEventListener('blur', blur);
  };
}

registerTool({
  id: 'edit',
  label: 'Edit strokes and points (F8 toggles point level)',
  icon: '⌖',
  shortcut: 'A',
  cursor: 'default',
  order: 22,
  onActivate(ctx) {
    removeKeys?.();
    removeKeys = installKeys(ctx.requestRender);
  },
  onDeactivate() {
    removeKeys?.();
    removeKeys = null;
    edit.keys.d = false;
  },
  onPointerDown: edit.onPointerDown,
  onPointerMove: edit.onPointerMove,
  onPointerUp: edit.onPointerUp,
  onCancel: edit.onCancel,
  drawOverlay: (g, ctx) => edit.drawOverlay(g, ctx),
});
