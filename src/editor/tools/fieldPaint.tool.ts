/**
 * Field paint mode (spec "forces" > Vector field details): brushes comb / swirl / pinch / bulge /
 * smooth / erase / set paint the active vector field; radius and strength follow pen pressure.
 * One drag = one undo step (the grid is edited in place while dragging, committed on pen-up).
 */
import { mat4 } from 'gl-matrix';
import type { Id } from '../../core';
import { decodeFloats, fieldGrid, listFields, localToGrid, paintField, type VectorField } from '../../engine/forces/field';
import { transformPoint } from '../../engine/scene/xform';
import { commitFieldData, newField } from '../forces/commands';
import { useForcesUi } from '../forces/state';
import { docStore, requestRender } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import { registerTool, type ToolContext } from './registry';

let active: { field: VectorField; before: string; last: [number, number] | null; pointerId: number } | null = null;
let raf = 0;

function activeField(): VectorField | null {
  const ui = useForcesUi.getState();
  const fields = listFields(docStore.doc);
  let f = fields.find((x) => x.id === ui.activeField) ?? fields[0];
  if (!f) {
    const id = newField();
    f = listFields(docStore.doc).find((x) => x.id === id) as VectorField;
  }
  if (f && ui.activeField !== f.id) ui.set({ activeField: f.id });
  return f ?? null;
}

function gridPoint(ctx: ToolContext, f: VectorField, e: PointerEvent): [number, number] | null {
  const [px, py] = ctx.toCanvasPx(e);
  const hit = ctx.hitSurface(px, py);
  if (!hit) return null;
  const scene = currentScene();
  let local = hit.local;
  if (hit.surfaceId !== f.surface) {
    const w = transformPoint((scene.worldMatrices.get(hit.surfaceId) as mat4) ?? mat4.create(), hit.local);
    local = transformPoint(mat4.invert(mat4.create(), (scene.worldMatrices.get(f.surface) as mat4) ?? mat4.create()) ?? mat4.create(), w);
  }
  return localToGrid(f, local[0], local[1]);
}

function dab(ctx: ToolContext, e: PointerEvent) {
  if (!active) return;
  const ui = useForcesUi.getState();
  const f = active.field;
  const p = gridPoint(ctx, f, e);
  if (!p) return;
  const pressure = e.pointerType === 'mouse' ? 1 : Math.max(0.05, e.pressure || 0.5);
  const radius = (ui.brushRadius / f.size[0]) * (f.w - 1) * pressure;
  const dir: [number, number] = active.last ? [p[0] - active.last[0], p[1] - active.last[1]] : [0, 0];
  if (ui.brush === 'comb' && Math.hypot(dir[0], dir[1]) < 0.25) return;
  paintField(fieldGrid(f), { type: ui.brush, cx: p[0], cy: p[1], radius, strength: ui.brushStrength * pressure, dir, value: ui.brushValue });
  active.last = p;
  ctx.requestRender();
}

function animate() {
  cancelAnimationFrame(raf);
  const tick = () => {
    if (useForcesUi.getState().fieldDisplay === 'streamlines') requestRender();
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

registerTool({
  dynamic: 'forces',
  id: 'fieldPaint',
  label: 'Field paint',
  icon: '≋',
  shortcut: 'Shift+V',
  cursor: 'crosshair',
  order: 61,
  onActivate() {
    activeField();
    if (useForcesUi.getState().fieldDisplay === 'off') useForcesUi.getState().set({ fieldDisplay: 'arrows' });
    animate();
  },
  onDeactivate() {
    cancelAnimationFrame(raf);
  },
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const f = activeField();
    if (!f) return;
    fieldGrid(f); // decode before editing
    active = { field: f, before: f.data, last: null, pointerId: e.pointerId };
    active.last = gridPoint(ctx, f, e);
    if (useForcesUi.getState().brush !== 'comb') dab(ctx, e);
  },
  onPointerMove(e, ctx) {
    if (!active || e.pointerId !== active.pointerId) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of events.length ? events : [e]) dab(ctx, ev);
  },
  onPointerUp() {
    if (!active) return;
    const { field, before } = active;
    active = null;
    commitFieldData(field.id as Id, before);
  },
  onCancel(ctx) {
    if (!active) return;
    // restore the grid from the data before the drag
    const g = fieldGrid(active.field);
    const before = decodeFloats(active.before);
    if (before.length === g.data.length) g.data.set(before);
    active = null;
    ctx.requestRender();
  },
  drawOverlay(g, ctx, pointer) {
    if (!pointer) return;
    const ui = useForcesUi.getState();
    const r = ui.brushRadius * ctx.pxPerUnit();
    const d = globalThis.devicePixelRatio || 1;
    g.strokeStyle = 'rgba(120,220,160,0.9)';
    g.lineWidth = d;
    g.beginPath();
    g.arc(pointer[0], pointer[1], Math.max(3, r), 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = 'rgba(120,220,160,0.9)';
    g.font = `${10 * d}px sans-serif`;
    g.fillText(ui.brush, pointer[0] + r + 4 * d, pointer[1]);
  },
});
