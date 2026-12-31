/**
 * Shape helper (U): line, arc, ellipse, rectangle that become ordinary strokes (drawing/shapes.ts).
 * Drag from corner to corner (Shift = square/circle, Ctrl = from the centre). Arc: drag the chord,
 * release, move to bend, click to finish. Escape cancels. One stroke = one undo step.
 */
import { vec3, type mat4 } from 'gl-matrix';
import { addStroke, newId, newSeed, type Brush, type Id, type Vec3 } from '../../core';
import { resampleByArcLength } from '../../curves/arcLength';
import { worldToCanvas } from '../../engine/camera';
import { drawingPrefs } from '../drawing/drawingState';
import { shapePath, shapeStroke, type ShapeInput } from '../drawing/shapes';
import { ensureDrawingForStroke, refuseDrawingHere } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { activeDrawing, activeLook, activeSurfaceId, docStore } from '../state/session';
import { brushScalesAt, scaleBrush, surfaceNormals } from '../viewport3d/paneControl';
import { currentScene } from '../viewport3d/sceneCache';
import { registerTool, type ToolContext } from './registry';

interface ShapeDrag {
  pointerId: number;
  phase: 'drag' | 'bend';
  surfaceId: Id;
  brush: Brush;
  a: Vec3;
  b: Vec3;
  through?: Vec3;
  square: boolean;
  fromCentre: boolean;
  moved: boolean;
}

let drag: ShapeDrag | null = null;

const input = (d: ShapeDrag): ShapeInput => ({
  kind: drawingPrefs().shapeKind, a: d.a, b: d.b, through: d.through, square: d.square, fromCentre: d.fromCentre || drawingPrefs().shapeFromCentre,
});

function hit(e: PointerEvent, ctx: ToolContext): Vec3 | null {
  const [x, y] = ctx.toCanvasPx(e);
  return ctx.hitSurface(x, y)?.local ?? null;
}

function commit(ctx: ToolContext) {
  const d = drag;
  drag = null;
  if (!d || !d.moved) return ctx.requestRender();
  const sp = shapePath(input(d));
  const home = activeDrawing();
  if (!sp || !home) return ctx.requestRender();
  const look = activeLook();
  // label contains "Draw" so live symmetry treats it like a pen stroke (symmetry/live.ts)
  docStore.beginGesture('Draw shape');
  const drawing = ensureDrawingForStroke(home.layer.id, useEditor.getState().frame);
  if (!drawing) {
    docStore.endGesture();
    return ctx.requestRender();
  }
  const stroke = shapeStroke(sp, {
    id: newId('k'), surface: d.surfaceId, look: look?.id ?? docStore.doc.settings.defaultLook,
    color: useEditor.getState().brush.color, seed: newSeed(), brush: d.brush, preset: drawingPrefs().shapePressure,
  });
  stroke.normals = surfaceNormals(d.surfaceId, stroke.curve.points);
  docStore.execute(addStroke(stroke, home.layer.id, drawing.id));
  docStore.endGesture();
  ctx.requestRender();
}

registerTool({
  id: 'shape',
  label: 'Shapes (line, arc, ellipse, rectangle)',
  icon: '▭',
  shortcut: 'U',
  cursor: 'crosshair',
  order: 13,
  workspaces: ['draw', 'edit'],
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    if (!drag && refuseDrawingHere()) return; // a comp layer takes no strokes
    if (drag?.phase === 'bend') {
      const p = hit(e, ctx);
      if (p) drag.through = p;
      commit(ctx);
      return;
    }
    const surfaceId = activeSurfaceId();
    const p = hit(e, ctx);
    if (!surfaceId || !p) return;
    const [x, y] = ctx.toCanvasPx(e);
    const scales = brushScalesAt(ctx.frameView(), x, y);
    drag = {
      pointerId: e.pointerId, phase: 'drag', surfaceId, brush: scaleBrush(useEditor.getState().brush, scales.width),
      a: p, b: p, square: e.shiftKey, fromCentre: e.ctrlKey || e.metaKey, moved: false,
    };
  },
  onPointerMove(e, ctx) {
    if (!drag) return;
    const p = hit(e, ctx);
    if (!p) return;
    drag.square = e.shiftKey;
    drag.fromCentre = e.ctrlKey || e.metaKey;
    if (drag.phase === 'bend') drag.through = p;
    else if (e.pointerId === drag.pointerId) {
      drag.b = p;
      drag.moved = true;
    }
    ctx.requestRender();
  },
  onPointerUp(e, ctx) {
    if (!drag || drag.phase !== 'drag' || e.pointerId !== drag.pointerId) return;
    if (drawingPrefs().shapeKind === 'arc' && drag.moved) {
      drag.phase = 'bend';
      return;
    }
    commit(ctx);
  },
  onCancel(ctx) {
    drag = null;
    ctx.requestRender();
  },
  onDeactivate() {
    drag = null;
  },
  drawOverlay(g, ctx) {
    if (!drag || !drag.moved) return;
    const sp = shapePath(input(drag));
    if (!sp) return;
    const world = currentScene().worldMatrices.get(drag.surfaceId) as mat4 | undefined;
    const fv = ctx.frameView();
    const res = resampleByArcLength(sp.path, 128);
    const q = vec3.create();
    g.save();
    const c = useEditor.getState().brush.color;
    g.strokeStyle = `rgba(${c.slice(0, 3).map((v) => Math.round(v * 255)).join(',')},0.8)`;
    g.lineWidth = Math.max(1, drag.brush.width * ctx.pxPerUnit() * 0.5);
    g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i < res.count; i++) {
      vec3.set(q, res.positions[i * 3], res.positions[i * 3 + 1], res.positions[i * 3 + 2]);
      if (world) vec3.transformMat4(q, q, world);
      const s = worldToCanvas([q[0], q[1], q[2]], fv.vp, fv.size);
      if (!s) continue;
      if (i === 0) g.moveTo(s[0], s[1]);
      else g.lineTo(s[0], s[1]);
    }
    if (sp.path.closed) g.closePath();
    g.stroke();
    g.restore();
  },
});
