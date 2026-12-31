/**
 * Brush: Pointer Events with getCoalescedEvents (no tablet samples dropped), pressure/tilt/twist
 * capture, live stroke through the engine fast path, and at pen-up: Schneider fit of the curve,
 * channel curves from the dynamics grid, raw recording kept on the stroke, one AddStroke command.
 */
import {
  addStroke, DynamicsEvaluator, newId, newSeed, RAW_LAYOUT, RAW_STRIDE,
  type Brush, type Id, type PenSample, type Stroke,
} from '../../core';
import type { Vec3 } from '../../curves/vec3';
import { useEditor } from '../state/editorStore';
import { activeDrawing, activeLook, activeSurfaceId, docStore } from '../state/session';
import { ensureDrawingForStroke, refuseDrawingHere } from '../frames/ops';
import { hookLiveColor, runBrushHooks } from '../drawing/brushHooks';
import { submitFit } from '../drawing/fitClient';
import type { FitResult } from '../drawing/fitJob';
import { penFilter } from '../drawing/penFilter';
import { predictedTip } from '../drawing/predictedTip';
import { drawSizeRing } from '../drawing/brushSize';
import { eraserCancel, eraserDown, eraserMove, eraserUp, isPenEraser } from '../drawing/eraserSession';
import { brushScalesAt, scaleBrush, surfaceNormals } from '../viewport3d/paneControl';
import { drawingSoundBegin, drawingSoundEnd, drawingSoundPush } from '../sound/drawingSound';
import { registerTool, type ToolContext } from './registry';

interface Active {
  pointerId: number;
  samples: PenSample[];
  ev: DynamicsEvaluator;
  seed: number;
  surfaceId: Id;
  lastPx: [number, number] | null;
  /** Brush converted to the active surface's local units (viewport3d/paneControl.ts). */
  brush: Brush;
  /** Local units per canvas px at the stroke start (fit tolerance). */
  perPx: number;
  /** Surface units per brush unit where the stroke started (1 on the home plane). */
  unitScale: number;
  /** Last few accepted pen positions (canvas px), for the predicted tip's direction. */
  recent: [number, number][];
  /** The stroke sounds while drawn (editor/sound/drawingSound.ts); false = no sound calls at all. */
  sound: boolean;
}

let active: Active | null = null;

function penSampleFrom(e: PointerEvent, local: Vec3, mousePressure: number): PenSample {
  const isMouse = e.pointerType === 'mouse';
  return {
    x: local[0],
    y: local[1],
    z: local[2],
    pressure: isMouse ? mousePressure : e.pressure,
    tiltX: e.tiltX ?? 0,
    tiltY: e.tiltY ?? 0,
    twist: e.twist ?? 0,
    t: e.timeStamp,
  };
}

function addEvents(events: PointerEvent[], ctx: ToolContext) {
  const a = active;
  if (!a) return;
  const brush = useEditor.getState().brush;
  for (const ev of events) {
    const px = penFilter.position(ctx.toCanvasPx(ev)); // stabiliser (drawing/penFilter.ts)
    if (!px) continue;
    if (a.lastPx && brush.sampleSpacing > 0 && Math.hypot(px[0] - a.lastPx[0], px[1] - a.lastPx[1]) < brush.sampleSpacing) continue;
    const hit = ctx.hitSurface(px[0], px[1]);
    if (!hit) continue;
    const s = penSampleFrom(ev, hit.local, brush.mousePressure);
    // pens report pressure 0 on hover-like events while down; ignore them
    if (ev.pointerType === 'pen' && s.pressure <= 0 && a.samples.length > 0) continue;
    s.pressure = penFilter.pressure(s.pressure, ev.pointerType); // calibration curve + smoothing
    a.samples.push(s);
    a.lastPx = px;
    a.recent.push(px);
    if (a.recent.length > 6) a.recent.shift();
    if (a.sound) drawingSoundPush(px[0], px[1], s.pressure, s.tiltX, s.tiltY, ev.timeStamp);
    runBrushHooks((h) => h.sample?.(s, hit.local));
    const ch = a.ev.push(s);
    ctx.engine?.live.append(hit.local, ch);
  }
  const last = a.samples[a.samples.length - 1];
  if (last) useEditor.getState().setStatus({ pressure: last.pressure });
  ctx.requestRender();
}

function finish(ctx: ToolContext) {
  const a = active;
  active = null;
  predictedTip.clear();
  if (!a) return;
  if (a.sound) drawingSoundEnd(performance.now());
  if (a.samples.length === 0) {
    ctx.engine?.live.end();
    ctx.requestRender();
    return;
  }
  // pen-up fit (curve + channels) runs in a worker when it pays off (drawing/fitClient.ts); the live
  // stroke is held on screen (even while the next stroke is drawn) until the result commits as one undo step
  const engine = ctx.engine;
  const held = engine?.live.hold() ?? 0;
  const brush = useEditor.getState().brush;
  const look = activeLook();
  const frame = useEditor.getState().frame;
  const home0 = activeDrawing();
  submitFit({ samples: a.samples, brush: a.brush, seed: a.seed, tolerance: brush.fitTolerance * a.perPx, cornerAngle: brush.cornerAngle }, (res) => {
    try {
      commit(ctx, a, brush, look, frame, home0, res);
    } finally {
      engine?.live.release(held);
    }
  });
}

function commit(ctx: ToolContext, a: Active, brush: Brush, look: ReturnType<typeof activeLook>, frame: number, home0: ReturnType<typeof activeDrawing>, res: FitResult) {
  let home = home0;
  if (!home) return ctx.requestRender();
  docStore.beginGesture('Draw stroke');
  {
    // frames: the drawing at this frame, or a new one (blank frame / inside a hold), per frames/ops.ts
    const drawing = ensureDrawingForStroke(home.layer.id, frame);
    if (!drawing) {
      docStore.endGesture();
      ctx.requestRender();
      return;
    }
    home = { layer: home.layer, drawing };
  }
  const fit = { path: { points: res.points } };
  const raw: number[] = [];
  for (const s of a.samples) raw.push(s.x, s.y, s.z, s.pressure, s.tiltX, s.tiltY, s.twist, s.t - a.samples[0].t);
  const stroke: Stroke = {
    id: newId('k'),
    kind: 'ink',
    surface: a.surfaceId,
    look: look?.id ?? docStore.doc.settings.defaultLook,
    color: [...brush.color],
    seed: a.seed,
    curve: { type: 'bezier', closed: false, count: fit.path.points.length / 9, points: roundAll(fit.path.points) },
    raw: brush.keepRaw ? { layout: RAW_LAYOUT, count: raw.length / RAW_STRIDE, data: roundAll(raw) } : undefined,
    channels: res.channels,
    // reference width for the dot spacing: the same rule as the live stroke (engine liveDotSpacingFor)
    dotWidth: a.brush.width,
    // so the dot count matches the same brush on the home plane, whatever the surface's scale or distance
    ...(Math.abs(a.unitScale - 1) > 1e-6 ? { unitScale: Math.round(a.unitScale * 1e6) / 1e6 } : {}),
  };
  // surface normal per anchor, surface-local (spec "space": stored with the stroke)
  stroke.normals = surfaceNormals(a.surfaceId, stroke.curve.points);
  if (!stroke.raw) delete stroke.raw;
  runBrushHooks((h) => h.finish?.(stroke, a.samples));
  docStore.execute(addStroke(stroke, home.layer.id, home.drawing!.id));
  docStore.endGesture();
  ctx.requestRender();
}

/** Keep files compact: 4 decimals is far below a pixel. */
function roundAll(a: number[]): number[] {
  return a.map((v) => Math.round(v * 1e4) / 1e4);
}

registerTool({
  id: 'brush',
  label: 'Brush',
  icon: '✎',
  shortcut: 'B',
  cursor: 'crosshair',
  order: 10,
  onPointerDown(e, ctx) {
    if (isPenEraser(e)) return eraserDown(e, ctx); // pen eraser end erases (drawing/eraserSession.ts)
    if (e.button !== 0 || refuseDrawingHere()) return; // a comp layer takes no strokes
    const surfaceId = activeSurfaceId();
    if (!surfaceId) return;
    const [px, py] = ctx.toCanvasPx(e);
    const fv = ctx.frameView();
    const scales = brushScalesAt(fv, px, py);
    const brush = scaleBrush(useEditor.getState().brush, scales.width);
    const seed = newSeed();
    const look = activeLook();
    const home = activeDrawing();
    active = { pointerId: e.pointerId, samples: [], ev: new DynamicsEvaluator(brush, seed), seed, surfaceId, lastPx: null, brush, perPx: scales.perCanvasPx, recent: [], unitScale: scales.width, sound: false };
    active.sound = drawingSoundBegin(e.timeStamp, fv, brush, look, seed);
    runBrushHooks((h) => h.begin?.({ brush, surfaceId, seed, unitScale: scales.width }));
    penFilter.begin();
    ctx.engine?.live.begin({
      surfaceId,
      lookId: look?.id ?? docStore.doc.settings.defaultLook,
      layerId: home?.layer.id ?? '',
      color: hookLiveColor() ?? [...brush.color],
      seed,
      baseWidth: brush.width,
      unitScale: scales.width,
      // about one canvas pixel: the live stroke trails the pen by at most this (bake/live.ts)
      spacing: scales.perCanvasPx,
    });
    addEvents([e], ctx);
  },
  onPointerMove(e, ctx) {
    if (eraserMove(e, ctx)) return;
    if (!active || e.pointerId !== active.pointerId) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    addEvents(events.length ? events : [e], ctx);
    const a = active;
    predictedTip.update(e, ctx.toCanvasPx, a.lastPx, a.recent[0] ?? null, Math.min(48, Math.max(8, 2 * a.brush.width * ctx.pxPerUnit())));
  },
  onPointerUp(e, ctx) {
    if (eraserUp(e, ctx)) return;
    if (!active || e.pointerId !== active.pointerId) return;
    addEvents(penFilter.finishEvents(e), ctx); // light/heavy stabiliser: end at the pen
    finish(ctx);
  },
  onCancel(ctx) {
    eraserCancel(ctx);
    predictedTip.clear();
    if (active?.sound) drawingSoundEnd(performance.now());
    active = null;
    ctx.engine?.live.end();
    ctx.requestRender();
  },
  drawOverlay(g, ctx, pointer) {
    if (active) predictedTip.draw(g, active.brush.width * ctx.pxPerUnit() * 0.5);
    if (active) return;
    const r = (useEditor.getState().brush.width / 2) * ctx.pxPerUnit();
    drawSizeRing(g, pointer, Math.max(2, r), 'rgba(128,128,128,0.9)');
  },
});

