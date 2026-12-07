/**
 * Eraser interaction (used by eraser.tool.ts and by the brush when the pen's eraser end is down).
 * One drag = one undo step (docStore gesture). Coverage is measured against the strokes' projected
 * outlines from the engine's last frame (see erase.ts).
 */
import { drawSizeRing, sizeFlashActive } from './brushSize';
import { drawingAt, findById, removeItems, replaceObject, setProperty, type Id, type Stroke } from '../../core';
import type { Curve1D } from '../../curves/curve1d';
import { insertStrokesAfter, replaceStrokes } from '../edit/commands';
import { useEditor } from '../state/editorStore';
import { activeLayerId, docStore } from '../state/session';
import type { ToolContext } from '../tools/registry';
import { surfaceNormals } from '../viewport3d/paneControl';
import { accumulateMask, coveredIntervals, cutErase, MASK_SIZE, outlineTouches, softEraseOpacity, type Capsule } from './erase';
import { drawingPrefs } from './drawingState';

interface Session {
  pointerId: number;
  last: [number, number];
  /** Strokes changed since the engine's last frame: their outlines are stale until it renders again. */
  stale: Set<Id>;
  staleFrame: unknown;
  soft: Map<Id, { original: Curve1D | undefined; mask: Float32Array }>;
  touched: boolean;
}

let session: Session | null = null;

export const eraserActive = () => session !== null;

/** Pen eraser end: button 5 on down, buttons bit 32 while pressed. */
export function isPenEraser(e: PointerEvent): boolean {
  return e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0);
}

export function eraserRadiusPx(): number {
  return drawingPrefs().eraserSize * (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
}

/** Stroke ids the eraser may change: visible, unlocked, at the current frame (active layer by default). */
function candidates(): Stroke[] {
  const doc = docStore.doc;
  const frame = useEditor.getState().frame;
  const onlyActive = drawingPrefs().eraserActiveLayer;
  const active = activeLayerId();
  const out: Stroke[] = [];
  for (const layer of doc.layers) {
    if (layer.visible === false || layer.locked) continue;
    if (onlyActive && layer.id !== active) continue;
    const d = drawingAt(layer, frame);
    if (!d) continue;
    for (const id of d.strokes) {
      const s = findById<Stroke>(doc, id);
      // fills follow their outlines: erasing an outline reshapes or removes them (core/fill.ts)
      if (s && s.visible !== false && !s.locked && s.curve && s.kind !== 'fill') out.push(s);
    }
  }
  return out;
}

export function eraserDown(e: PointerEvent, ctx: ToolContext): void {
  const p = ctx.toCanvasPx(e);
  docStore.beginGesture('Erase');
  session = { pointerId: e.pointerId, last: p, stale: new Set(), staleFrame: ctx.engine?.lastFrame, soft: new Map(), touched: false };
  apply(p, ctx);
}

export function eraserMove(e: PointerEvent, ctx: ToolContext): boolean {
  if (!session || e.pointerId !== session.pointerId) return false;
  const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
  const last = events.length ? events[events.length - 1] : e;
  apply(ctx.toCanvasPx(last), ctx);
  return true;
}

export function eraserUp(e: PointerEvent | null, ctx: ToolContext): boolean {
  if (!session || (e && e.pointerId !== session.pointerId)) return false;
  const s = session;
  session = null;
  if (s.touched) docStore.endGesture();
  else docStore.cancelGesture();
  ctx.requestRender();
  return true;
}

export function eraserCancel(ctx: ToolContext): void {
  if (!session) return;
  session = null;
  docStore.cancelGesture();
  ctx.requestRender();
}

function apply(p: [number, number], ctx: ToolContext) {
  const s = session;
  const engine = ctx.engine;
  if (!s || !engine) return;
  if (engine.lastFrame !== s.staleFrame) {
    s.stale.clear();
    s.staleFrame = engine.lastFrame;
  }
  const prefs = drawingPrefs();
  const cap: Capsule = { ax: s.last[0], ay: s.last[1], bx: p[0], by: p[1], r: eraserRadiusPx() };
  s.last = p;
  const mode = prefs.eraserMode;
  const remove: Id[] = [];
  for (const st of candidates()) {
    if (s.stale.has(st.id)) continue;
    const outline = engine.strokeOutline(st.id);
    if (!outline || outline.length < 3) continue;
    if (mode === 'whole') {
      if (outlineTouches(outline, cap)) remove.push(st.id);
    } else if (mode === 'cut') {
      const covered = coveredIntervals(outline, cap);
      if (!covered.length) continue;
      const pieces = cutErase(st, covered);
      if (!pieces) continue;
      s.touched = true;
      s.stale.add(st.id);
      if (!pieces.length) {
        remove.push(st.id);
        continue;
      }
      for (const piece of pieces) {
        if (Array.isArray(st.normals)) piece.normals = surfaceNormals(piece.surface, piece.curve.points);
        s.stale.add(piece.id);
      }
      const [first, ...rest] = pieces;
      docStore.execute(replaceStrokes([first], 'Erase (cut)'));
      if (rest.length) docStore.execute(insertStrokesAfter(first.id, rest, 'Erase (cut)'));
    } else {
      let rec = s.soft.get(st.id);
      if (!rec) {
        rec = { original: st.channels?.opacity, mask: new Float32Array(MASK_SIZE) };
        s.soft.set(st.id, rec);
      }
      if (!accumulateMask(rec.mask, outline, cap, prefs.eraserHardness)) continue;
      s.touched = true;
      const opacity = softEraseOpacity(rec.original, rec.mask, prefs.eraserStrength);
      // setProperty merges inside the gesture; a stroke without an opacity channel gets one via replace
      if (st.channels?.opacity) docStore.execute(setProperty(st.id, 'channels.opacity', opacity, 'Erase (soft)'));
      else docStore.execute(replaceObject({ ...st, channels: { ...(st.channels ?? {}), opacity } }, 'Erase (soft)'));
    }
  }
  if (remove.length) {
    s.touched = true;
    docStore.execute(removeItems(remove, 'Erase'));
    const sel = useEditor.getState().selection;
    if (sel.some((id) => remove.includes(id))) useEditor.getState().setSelection(sel.filter((id) => !remove.includes(id)));
  }
  ctx.requestRender();
}

/** Eraser cursor: a circle of the eraser radius (dashed for soft mode). */
export function drawEraserCursor(g: CanvasRenderingContext2D, pointer: [number, number] | null): void {
  if (!pointer) {
    drawSizeRing(g, null, eraserRadiusPx(), 'rgba(255,255,255,0.9)'); // after [ / ] with the pointer off the canvas
    return;
  }
  if (sizeFlashActive()) {
    drawSizeRing(g, pointer, eraserRadiusPx(), 'rgba(255,255,255,0.9)');
    return;
  }
  const r = eraserRadiusPx();
  g.save();
  g.lineWidth = Math.max(1, window.devicePixelRatio || 1);
  if (drawingPrefs().eraserMode === 'soft') g.setLineDash([4, 3]);
  g.strokeStyle = 'rgba(0,0,0,0.6)';
  g.beginPath();
  g.arc(pointer[0], pointer[1], r + 1, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.beginPath();
  g.arc(pointer[0], pointer[1], r, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}
