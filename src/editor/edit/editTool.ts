/**
 * The Edit tool: stroke and point selection levels (F8 toggles), click / Shift / Ctrl, box and lasso,
 * point dragging with soft selection, Bezier handles, NURBS CVs and edit points, width handles,
 * and a transform box (move / rotate / scale about a movable pivot; hold D to drag the pivot).
 */
import { coalesce, dropCoalesced, flushCoalesced } from '../gizmo/directDrag';
import type { Id, Stroke } from '../../core';
import { findById } from '../../core';
import { anchorCount } from '../../curves/bezier';
import { evaluateCurve1D, type Curve1D, type CurveKey } from '../../curves/curve1d';
import { isNurbsCurve } from '../../curves/nurbsStroke';
import { cvCount, getCv } from '../../curves/nurbs';
import { type Vec3, cross, normalize, sub, distance } from '../../curves/vec3';
import { worldToCanvas } from '../../engine/camera';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { strokeOnly } from '../comps/pick';
import type { ToolContext } from '../tools/registry';
import { commitStrokeEdits, viewStroke } from '../shapekeys/shapeKeys';
import { useEditState } from './editState';
import {
  dragCurvePoint, editPoints, moveHandle, pointArcPositions, softWeights, strokePath, transformPoints, transformStroke,
} from './ops';
import { gizmoDown, pointGizmo } from './pointGizmo';

type Pt = [number, number];
import { dpr, fromCanvas, localToWorld, modelOf, pointInPolygon, sceneNow, toCanvas, viaCanvas } from './view';
import { drawSymmetryGuides } from '../symmetry/overlay';

type Drag =
  | { kind: 'move'; start: Pt; originals: Map<Id, Stroke>; whole: boolean }
  | { kind: 'gizmo' }
  | { kind: 'pivot'; start: Pt }
  | { kind: 'handle'; id: Id; index: number; side: 'in' | 'out'; original: Stroke }
  | { kind: 'width'; id: Id; index: number; u: number; anchor: Vec3; side: Vec3; original: Stroke }
  | { kind: 'editPoint'; id: Id; from: Vec3; original: Stroke }
  | { kind: 'marquee'; start: Pt; path: Pt[]; mode: 'add' | 'remove' | 'replace' };

let drag: Drag | null = null;
export const keys = { d: false };
let lastClick = { t: 0, x: 0, y: 0 };
let info = '';

const HIT = () => 7 * dpr();
/** Strokes as shown at the current frame (shape keys evaluated: shapekeys/shapeKeys.ts). */
const strokeOf = (id: Id) => {
  const s = findById<Stroke>(docStore.doc, id);
  return s ? viewStroke(s) : undefined;
};

function selectedStrokes(): Stroke[] {
  return useEditor.getState().selection.map(strokeOf).filter((s): s is Stroke => !!s && !!s.curve && s.kind !== 'fill');
}

// ---------------------------------------------------------------------------- geometry helpers

/** Canvas positions of a stroke's editable points. */
function projectedPoints(ctx: ToolContext, s: Stroke): (Pt | null)[] {
  const fv = ctx.frameView();
  const m = modelOf(s);
  return editPoints(s).map((p) => toCanvas(fv, m, p));
}

function setPivotFromCanvas(ctx: ToolContext, x: number, y: number) {
  const hit = ctx.hitSurface(x, y);
  if (!hit) return;
  const m = sceneNow().scene.worldMatrices.get(hit.surfaceId);
  useEditState.getState().patch({ pivot: m ? localToWorld(m, hit.local) : hit.local });
}

/** Side direction (in the surface plane) at an anchor, and the anchor's u along the stroke. */
function widthHandles(s: Stroke): { index: number; u: number; anchor: Vec3; side: Vec3; width: number }[] {
  if (isNurbsCurve(s.curve)) return [];
  const p = strokePath(s);
  const n = anchorCount(p);
  if (n > 300) return [];
  const arcs = pointArcPositions(s);
  const out = [];
  const w: Curve1D | undefined = s.channels?.width;
  for (let i = 0; i < n; i++) {
    const a: Vec3 = [p.points[i * 9], p.points[i * 9 + 1], p.points[i * 9 + 2]];
    const hin: Vec3 = [p.points[i * 9 + 3], p.points[i * 9 + 4], p.points[i * 9 + 5]];
    const hout: Vec3 = [p.points[i * 9 + 6], p.points[i * 9 + 7], p.points[i * 9 + 8]];
    let tan = normalize(sub(hout, hin), [0, 0, 0]);
    if (tan[0] === 0 && tan[1] === 0 && tan[2] === 0) {
      const nb = editPoints(s)[Math.min(n - 1, i + 1)], pb = editPoints(s)[Math.max(0, i - 1)];
      tan = normalize(sub(nb, pb));
    }
    const side = normalize(cross([0, 0, 1], tan), [0, 1, 0]);
    const width = w?.keys.length ? evaluateCurve1D(w, arcs[i]) : 8;
    out.push({ index: i, u: arcs[i], anchor: a, side, width });
  }
  return out;
}

/** Set the width channel to `value` at u (key replaced if close, else inserted). */
export function setChannelAt(c: Curve1D | undefined, u: number, value: number, snap = 0.02): Curve1D {
  const keys: CurveKey[] = (c?.keys ?? [[0, value], [1, value]]).map((k) => [...k] as CurveKey);
  const i = keys.findIndex((k) => Math.abs(k[0] - u) < snap);
  if (i >= 0) keys[i] = [keys[i][0], value];
  else {
    keys.push([u, value]);
    keys.sort((a, b) => a[0] - b[0]);
  }
  return { ...(c ?? {}), keys };
}

// ---------------------------------------------------------------------------- selection

function setPointsFor(map: Record<Id, number[]>) {
  useEditState.getState().setPoints(map);
}

function hitPoint(ctx: ToolContext, x: number, y: number): { id: Id; index: number } | null {
  let best: { id: Id; index: number } | null = null, bd = HIT();
  for (const s of selectedStrokes()) {
    projectedPoints(ctx, s).forEach((p, i) => {
      if (!p) return;
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d <= bd) {
        bd = d;
        best = { id: s.id, index: i };
      }
    });
  }
  return best;
}

function hitHandle(ctx: ToolContext, x: number, y: number): { id: Id; index: number; side: 'in' | 'out' } | null {
  const es = useEditState.getState();
  if (!es.showHandles) return null;
  const fv = ctx.frameView();
  for (const s of selectedStrokes()) {
    if (isNurbsCurve(s.curve)) continue;
    const m = modelOf(s);
    for (const i of es.points[s.id] ?? []) {
      for (const side of ['in', 'out'] as const) {
        const o = i * 9 + (side === 'in' ? 3 : 6);
        const c = toCanvas(fv, m, [s.curve.points[o], s.curve.points[o + 1], s.curve.points[o + 2]]);
        if (c && Math.hypot(c[0] - x, c[1] - y) <= HIT()) return { id: s.id, index: i, side };
      }
    }
  }
  return null;
}

function hitWidth(ctx: ToolContext, x: number, y: number) {
  const fv = ctx.frameView();
  for (const s of selectedStrokes()) {
    const m = modelOf(s);
    for (const h of widthHandles(s)) {
      const q: Vec3 = [h.anchor[0] + h.side[0] * h.width / 2, h.anchor[1] + h.side[1] * h.width / 2, h.anchor[2]];
      const c = toCanvas(fv, m, q);
      if (c && Math.hypot(c[0] - x, c[1] - y) <= HIT() * 0.8) return { s, h };
    }
  }
  return null;
}

function nearCurve(ctx: ToolContext, s: Stroke, x: number, y: number): Vec3 | null {
  const o = ctx.engine?.strokeOutline(s.id);
  if (!o) return null;
  let best = -1, bd = HIT() * 1.5;
  for (let i = 0; i < o.length / 3; i++) {
    const d = Math.hypot(o[i * 3] - x, o[i * 3 + 1] - y);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  if (best < 0) return null;
  return fromCanvas(ctx.frameView(), modelOf(s), o[best * 3], o[best * 3 + 1]);
}

function finishMarquee(ctx: ToolContext, d: Extract<Drag, { kind: 'marquee' }>) {
  const poly: Pt[] = useEditState.getState().marquee === 'lasso'
    ? d.path
    : (() => {
        const e = d.path[d.path.length - 1] ?? d.start;
        return [d.start, [e[0], d.start[1]], e, [d.start[0], e[1]]] as Pt[];
      })();
  if (poly.length < 3) return;
  const es = useEditState.getState();
  const st = useEditor.getState();
  if (es.level === 'point' && st.selection.length) {
    const next: Record<Id, number[]> = d.mode === 'replace' ? {} : { ...es.points };
    for (const s of selectedStrokes()) {
      const cur = new Set(next[s.id] ?? []);
      projectedPoints(ctx, s).forEach((p, i) => {
        if (p && pointInPolygon(p[0], p[1], poly)) {
          if (d.mode === 'remove') cur.delete(i);
          else cur.add(i);
        }
      });
      next[s.id] = [...cur].sort((a, b) => a - b);
    }
    setPointsFor(next);
    return;
  }
  // stroke level: strokes touched by the marquee
  const hits: Id[] = [];
  for (const es2 of sceneNow().scene.strokes) {
    const o = ctx.engine?.strokeOutline(es2.stroke.id);
    if (!o) continue;
    for (let i = 0; i < o.length; i += 3) {
      if (pointInPolygon(o[i], o[i + 1], poly)) {
        hits.push(es2.stroke.id);
        break;
      }
    }
  }
  if (d.mode === 'replace') st.setSelection(hits);
  else if (d.mode === 'add') st.setSelection([...new Set([...st.selection, ...hits])]);
  else st.setSelection(st.selection.filter((id) => !hits.includes(id)));
}

// ---------------------------------------------------------------------------- pointer

export function onPointerDown(e: PointerEvent, ctx: ToolContext) {
  if (e.button !== 0) return;
  const [x, y] = ctx.toCanvasPx(e);
  const es = useEditState.getState();
  const st = useEditor.getState();
  const mode = e.shiftKey ? 'add' : e.ctrlKey || e.metaKey ? 'remove' : 'replace';
  const dbl = performance.now() - lastClick.t < 350 && Math.hypot(x - lastClick.x, y - lastClick.y) < 6 * dpr();
  lastClick = { t: performance.now(), x, y };

  // pivot (D held) and the manipulator
  if (keys.d) {
    setPivotFromCanvas(ctx, x, y);
    drag = { kind: 'pivot', start: [x, y] };
    return;
  }
  const fv0 = ctx.frameView();
  if (gizmoDown(x, y, { vp: fv0.vp, size: fv0.size }, e)) {
    drag = { kind: 'gizmo' };
    return;
  }

  if (es.level === 'point') {
    const hh = hitHandle(ctx, x, y);
    if (hh) {
      drag = { kind: 'handle', id: hh.id, index: hh.index, side: hh.side, original: structuredClone(strokeOf(hh.id)!) };
      docStore.beginGesture('Move handle');
      return;
    }
    const hp = hitPoint(ctx, x, y);
    if (hp) {
      const cur = new Set(es.points[hp.id] ?? []);
      let next: Record<Id, number[]>;
      if (dbl) next = { ...es.points, [hp.id]: [...Array(editPoints(strokeOf(hp.id)!).length).keys()] };
      else if (mode === 'remove') {
        cur.delete(hp.index);
        next = { ...es.points, [hp.id]: [...cur] };
      } else if (mode === 'add') {
        cur.add(hp.index);
        next = { ...es.points, [hp.id]: [...cur] };
      } else if (cur.has(hp.index)) next = es.points;
      else next = { [hp.id]: [hp.index] };
      setPointsFor(next);
      if (mode !== 'remove') {
        // drag moves all selected points (in the surface plane)
        const originals = new Map(selectedStrokes().map((s) => [s.id, structuredClone(s)]));
        drag = { kind: 'move', start: [x, y], originals, whole: false };
        docStore.beginGesture('Move points');
      }
      return;
    }
    const hw = hitWidth(ctx, x, y);
    if (hw) {
      drag = { kind: 'width', id: hw.s.id, index: hw.h.index, u: hw.h.u, anchor: hw.h.anchor, side: hw.h.side, original: structuredClone(hw.s) };
      docStore.beginGesture('Edit width');
      return;
    }
    if (es.editPointMode) {
      for (const s of selectedStrokes()) {
        if (!isNurbsCurve(s.curve)) continue;
        const on = nearCurve(ctx, s, x, y);
        if (on) {
          drag = { kind: 'editPoint', id: s.id, from: on, original: structuredClone(s) };
          docStore.beginGesture('Move edit point');
          return;
        }
      }
    }
  }

  const id = strokeOnly(ctx.engine?.pickStroke(x, y, 10 * dpr())); // clips are not edited here (Select tool)
  if (id) {
    if (mode === 'remove') st.setSelection(st.selection.filter((s) => s !== id));
    else if (mode === 'add') st.setSelection(st.selection.includes(id) ? st.selection : [...st.selection, id]);
    else if (!st.selection.includes(id)) st.setSelection([id]);
    if (es.level === 'point' && dbl) {
      const s = strokeOf(id);
      if (s) setPointsFor({ ...es.points, [id]: [...Array(editPoints(s).length).keys()] });
    }
    if (es.level === 'stroke' && mode !== 'remove') {
      const originals = new Map(selectedStrokes().map((s) => [s.id, structuredClone(s)]));
      drag = { kind: 'move', start: [x, y], originals, whole: true };
      docStore.beginGesture('Move strokes');
    }
    ctx.requestRender();
    return;
  }
  drag = { kind: 'marquee', start: [x, y], path: [[x, y]], mode };
}

export function onPointerMove(e: PointerEvent, ctx: ToolContext) {
  const d = drag;
  if (!d) return;
  if (d.kind === 'marquee') return applyMove(d, e, ctx);
  // edits re-bake the stroke: apply at most one per animation frame (gizmo/directDrag.ts)
  coalesce(() => {
    if (drag === d) applyMove(d, e, ctx);
  });
  ctx.requestRender();
}

function applyMove(d: Drag, e: PointerEvent, ctx: ToolContext) {
  const [x, y] = ctx.toCanvasPx(e);
  const fv = ctx.frameView();
  switch (d.kind) {
    case 'marquee':
      d.path.push([x, y]);
      break;
    case 'pivot':
      setPivotFromCanvas(ctx, x, y);
      break;
    case 'gizmo':
      pointGizmo.pointerMove(x, y, { vp: fv.vp, size: fv.size }, { shift: e.shiftKey, snap: e.ctrlKey || e.metaKey });
      break;
    case 'move': {
      let dx = x - d.start[0], dy = y - d.start[1];
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const fn = (px: number, py: number): Pt => [px + dx, py + dy];
      info = `move ${dx.toFixed(0)}, ${dy.toFixed(0)} px`;
      const es = useEditState.getState();
      const next: Stroke[] = [];
      for (const [id, s] of d.originals) {
        const f = viaCanvas(fv, modelOf(s), fn);
        if (d.whole) next.push(transformStroke(s, f));
        else {
          const sel = new Set(es.points[id] ?? []);
          if (!sel.size) continue;
          next.push(transformPoints(s, softWeights(s, sel, es.soft), f));
        }
      }
      if (next.length) docStore.execute(commitStrokeEdits(next, d.whole ? 'Move strokes' : 'Move points'));
      break;
    }
    case 'handle': {
      const q = fromCanvas(fv, modelOf(d.original), x, y);
      if (!q) break;
      const z = d.original.curve.points[d.index * 9 + 2];
      docStore.execute(commitStrokeEdits([moveHandle(d.original, d.index, d.side, [q[0], q[1], z])], 'Move handle'));
      break;
    }
    case 'width': {
      const q = fromCanvas(fv, modelOf(d.original), x, y);
      if (!q) break;
      const off = sub(q, d.anchor);
      const half = Math.max(0, off[0] * d.side[0] + off[1] * d.side[1] + off[2] * d.side[2]);
      const s = { ...d.original, channels: { ...d.original.channels, width: setChannelAt(d.original.channels?.width, d.u, half * 2) } };
      info = `width ${(half * 2).toFixed(1)}`;
      docStore.execute(commitStrokeEdits([s], 'Edit width'));
      break;
    }
    case 'editPoint': {
      const q = fromCanvas(fv, modelOf(d.original), x, y);
      if (!q) break;
      docStore.execute(commitStrokeEdits([dragCurvePoint(d.original, d.from, [q[0], q[1], d.from[2]])], 'Move edit point'));
      break;
    }
  }
  ctx.requestRender();
}

export function onPointerUp(_e: PointerEvent, ctx: ToolContext) {
  flushCoalesced();
  const d = drag;
  drag = null;
  info = '';
  if (!d) return;
  if (d.kind === 'marquee') {
    const e = d.path[d.path.length - 1];
    if (e && Math.hypot(e[0] - d.start[0], e[1] - d.start[1]) > 3 * dpr()) finishMarquee(ctx, d);
    else if (d.mode === 'replace') {
      // click on empty space
      if (useEditState.getState().level === 'point') setPointsFor({});
      else useEditor.getState().setSelection([]);
    }
  } else if (d.kind === 'gizmo') pointGizmo.pointerUp();
  else if (d.kind !== 'pivot') docStore.endGesture();
  ctx.requestRender();
}

export function onCancel(ctx: ToolContext) {
  dropCoalesced();
  if (drag?.kind === 'gizmo') pointGizmo.cancel();
  else if (drag && drag.kind !== 'marquee' && drag.kind !== 'pivot') docStore.cancelGesture();
  drag = null;
  ctx.requestRender();
}

// ---------------------------------------------------------------------------- overlay

export function drawOverlay(g: CanvasRenderingContext2D, ctx: ToolContext) {
  const s = dpr();
  const es = useEditState.getState();
  const fv = ctx.frameView();
  drawSymmetryGuides(g, ctx);
  g.save();
  g.lineWidth = s;
  if (es.level === 'point') {
    for (const st of selectedStrokes()) {
      const m = modelOf(st);
      const sel = new Set(es.points[st.id] ?? []);
      const weights = softWeights(st, sel, es.soft);
      const proj = projectedPoints(ctx, st);
      if (isNurbsCurve(st.curve)) {
        // control hull
        const n = st.curve.nurbs;
        g.strokeStyle = 'rgba(120,120,255,0.7)';
        g.beginPath();
        for (let i = 0; i < cvCount(n); i++) {
          const c = toCanvas(fv, m, getCv(n, i));
          if (!c) continue;
          if (i === 0) g.moveTo(c[0], c[1]);
          else g.lineTo(c[0], c[1]);
        }
        g.stroke();
      } else if (es.showHandles) {
        g.strokeStyle = 'rgba(40,150,255,0.8)';
        for (const i of sel) {
          const p = st.curve.points;
          const a = toCanvas(fv, m, [p[i * 9], p[i * 9 + 1], p[i * 9 + 2]]);
          if (!a) continue;
          for (const o of [3, 6]) {
            const h = toCanvas(fv, m, [p[i * 9 + o], p[i * 9 + o + 1], p[i * 9 + o + 2]]);
            if (!h) continue;
            g.beginPath();
            g.moveTo(a[0], a[1]);
            g.lineTo(h[0], h[1]);
            g.stroke();
            g.beginPath();
            g.arc(h[0], h[1], 3.5 * s, 0, Math.PI * 2);
            g.fillStyle = '#fff';
            g.fill();
            g.stroke();
          }
        }
      }
      // width handles
      g.fillStyle = 'rgba(0,180,120,0.9)';
      for (const h of widthHandles(st)) {
        const q: Vec3 = [h.anchor[0] + h.side[0] * h.width / 2, h.anchor[1] + h.side[1] * h.width / 2, h.anchor[2]];
        const c = toCanvas(fv, m, q);
        if (!c) continue;
        g.beginPath();
        g.moveTo(c[0], c[1] - 3.5 * s);
        g.lineTo(c[0] + 3.5 * s, c[1]);
        g.lineTo(c[0], c[1] + 3.5 * s);
        g.lineTo(c[0] - 3.5 * s, c[1]);
        g.closePath();
        g.fill();
      }
      proj.forEach((p, i) => {
        if (!p) return;
        const w = weights.get(i) ?? 0;
        const isSel = sel.has(i);
        g.fillStyle = isSel ? 'rgb(255,200,0)' : w > 0 ? `rgba(255,${Math.round(120 + 80 * w)},0,${0.4 + 0.6 * w})` : '#fff';
        g.strokeStyle = '#1a6fd0';
        const r = (isSel ? 4.5 : 3.5) * s;
        g.fillRect(p[0] - r, p[1] - r, 2 * r, 2 * r);
        g.strokeRect(p[0] - r, p[1] - r, 2 * r, 2 * r);
      });
    }
  }
  if (!(drag && drag.kind === 'marquee')) pointGizmo.draw(g, { vp: fv.vp, size: fv.size });
  const piv = es.pivot ? worldToCanvas(es.pivot, fv.vp, fv.size) : null;
  if (piv) {
    g.strokeStyle = 'rgba(255,60,60,0.95)';
    g.beginPath();
    g.arc(piv[0], piv[1], 6 * s, 0, Math.PI * 2);
    g.stroke();
  }
  if (drag?.kind === 'marquee' && drag.path.length > 1) {
    g.strokeStyle = 'rgba(40,150,255,0.9)';
    g.setLineDash([4 * s, 3 * s]);
    g.beginPath();
    if (es.marquee === 'lasso') {
      drag.path.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.closePath();
    } else {
      const e = drag.path[drag.path.length - 1];
      g.rect(drag.start[0], drag.start[1], e[0] - drag.start[0], e[1] - drag.start[1]);
    }
    g.stroke();
    g.setLineDash([]);
  }
  if (info) {
    g.font = `${12 * s}px sans-serif`;
    g.fillStyle = 'rgba(0,0,0,0.75)';
    g.fillText(info, 12 * s, ctx.canvas.height - 12 * s);
  }
  g.restore();
  void distance;
}
