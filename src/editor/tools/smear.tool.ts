/**
 * Smear tool (J): drag across lines like a wet finger. The smear is recorded as its own stroke
 * (kind "smear") with radius/strength/load/carried-colour channels and the targets it touched;
 * the engine displaces the targets at evaluation (engine/modifiers/smear.mod.ts), so the smudge
 * shows while dragging and can be edited, removed or replayed by keying the smear's reveal.head.
 * One drag = one undo step.
 */
import { addStroke, newId, newSeed, replaceObject, type Id, type Stroke } from '../../core';
import { fitBezierPath } from '../../curves/fit';
import type { Vec3 } from '../../curves/vec3';
import { ensureDrawingForStroke } from '../frames/ops';
import { buildSmearStroke, captureSmear, polylineCurve, type SmearSample, type TargetInk } from '../smear/capture';
import { gatherInks, surfaceWorld, useSmear, xf } from '../smear/state';
import { useEditor } from '../state/editorStore';
import { activeDrawing, activeSurfaceId, docStore } from '../state/session';
import { brushScalesAt, surfaceNormals } from '../viewport3d/paneControl';
import { registerTool, type ToolContext } from './registry';

interface Active {
  pointerId: number;
  id: Id;
  seed: number;
  surfaceId: Id;
  world: ArrayLike<number>;
  worldScale: number;
  /** Local units per brush unit at the start. */
  widthScale: number;
  perPx: number;
  samples: SmearSample[];
  inks: TargetInk[];
  layerId: Id;
  drawingId: Id | null;
  lastUpdate: number;
  added: boolean;
}

let active: Active | null = null;

function radiusUnits(): number {
  const r = useSmear.getState().radius;
  return r > 0 ? r : Math.max(1, useEditor.getState().brush.width / 2);
}

function addEvents(events: PointerEvent[], ctx: ToolContext) {
  const a = active;
  if (!a) return;
  const st = useSmear.getState();
  for (const ev of events) {
    const [px, py] = ctx.toCanvasPx(ev);
    const hit = ctx.hitSurface(px, py);
    if (!hit) continue;
    const pressure = ev.pointerType === 'pen' ? (ev.pressure > 0 ? ev.pressure : 0.5) : 1;
    const last = a.samples[a.samples.length - 1];
    if (last && Math.hypot(hit.local[0] - last.local[0], hit.local[1] - last.local[1], hit.local[2] - last.local[2]) < 0.5 * a.perPx) continue;
    const rk = st.pressureRadius && ev.pointerType === 'pen' ? 0.35 + 0.65 * pressure : 1;
    const radiusLocal = radiusUnits() * a.widthScale * rk;
    a.samples.push({
      local: [hit.local[0], hit.local[1], hit.local[2]],
      world: xf(a.world, hit.local),
      radiusLocal,
      radiusWorld: radiusLocal * a.worldScale,
      strength: st.strength * (ev.pointerType === 'pen' ? 0.6 + 0.6 * pressure : 1),
    });
  }
}

function build(a: Active, final: boolean): Stroke | null {
  if (a.samples.length < 2) return null;
  const st = useSmear.getState();
  const cap = captureSmear(a.samples, a.inks, st);
  let curve = polylineCurve(a.samples, Math.max(0.5, 2 * a.perPx));
  if (final) {
    const pts: Vec3[] = a.samples.map((s) => s.local as Vec3);
    const fit = fitBezierPath(pts, { tolerance: 1.5 * a.perPx });
    curve = { points: fit.path.points.map((v) => Math.round(v * 1e4) / 1e4), count: fit.path.points.length / 9 };
  }
  const color = useEditor.getState().brush.color;
  const stroke = buildSmearStroke({ id: a.id, surface: a.surfaceId, seed: a.seed, color: [color[0], color[1], color[2], color[3] ?? 1], curve }, a.samples, cap, st);
  stroke.normals = surfaceNormals(a.surfaceId, stroke.curve.points);
  return stroke;
}

function apply(a: Active, final: boolean, ctx: ToolContext) {
  const stroke = build(a, final);
  if (!stroke) return;
  if (!a.added) {
    // a smear edits ink that is already exposed here, so it joins the drawing on screen (held or not):
    // ensureDrawingForStroke would cut a hold into a new empty drawing and hide the very strokes it smears
    if (!a.drawingId) {
      const d = ensureDrawingForStroke(a.layerId, useEditor.getState().frame);
      if (!d) return;
      a.drawingId = d.id;
    }
    docStore.execute(addStroke(stroke, a.layerId, a.drawingId, 'Smear'));
    a.added = true;
  } else {
    docStore.execute(replaceObject(stroke, 'Smear'));
  }
  ctx.requestRender();
}

registerTool({
  id: 'smear',
  label: 'Smear',
  icon: '☝',
  shortcut: 'J',
  cursor: 'crosshair',
  order: 12,
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const surfaceId = activeSurfaceId();
    const home = activeDrawing();
    if (!surfaceId || !home) return;
    const [px, py] = ctx.toCanvasPx(e);
    const scales = brushScalesAt(ctx.frameView(), px, py);
    const world = surfaceWorld(surfaceId);
    docStore.beginGesture('Smear');
    active = {
      pointerId: e.pointerId, id: newId('k'), seed: newSeed(), surfaceId, world,
      worldScale: Math.hypot(world[0], world[1], world[2]) || 1,
      widthScale: scales.width, perPx: scales.perCanvasPx, samples: [],
      inks: gatherInks(useSmear.getState().targets), layerId: home.layer.id, drawingId: home.layer.locked ? null : home.drawing?.id ?? null, lastUpdate: 0, added: false,
    };
    addEvents([e], ctx);
  },
  onPointerMove(e, ctx) {
    const a = active;
    if (!a || e.pointerId !== a.pointerId) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    addEvents(events.length ? events : [e], ctx);
    const now = performance.now();
    if (now - a.lastUpdate > 40) {
      a.lastUpdate = now;
      apply(a, false, ctx);
    }
    ctx.requestRender();
  },
  onPointerUp(e, ctx) {
    const a = active;
    if (!a || e.pointerId !== a.pointerId) return;
    active = null;
    apply(a, true, ctx);
    const s = a.added ? docStore.doc.strokes.find((k) => k.id === a.id) : undefined;
    const targets = (s?.smear as { targets?: Id[] } | undefined)?.targets ?? [];
    if (!targets.length) docStore.cancelGesture();
    else docStore.endGesture();
    ctx.requestRender();
  },
  onCancel(ctx) {
    if (active) docStore.cancelGesture();
    active = null;
    ctx.requestRender();
  },
  drawOverlay(g, ctx, pointer) {
    if (!pointer) return;
    const r = radiusUnits() * ctx.pxPerUnit();
    g.strokeStyle = 'rgba(200,160,255,0.9)';
    g.setLineDash([4, 3]);
    g.lineWidth = 1;
    g.beginPath();
    g.arc(pointer[0], pointer[1], Math.max(3, r), 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  },
});
