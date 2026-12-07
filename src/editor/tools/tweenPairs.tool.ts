/**
 * Tween pairs view (editor/tween): overlays the two key drawings of the segment at the current frame
 * (first key blue, next key orange) with numbered strokes and thin lines between paired strokes.
 * Click a stroke of one key, then a stroke of the other key to pair them (their old partners become
 * unpaired). Click the same stroke again or empty canvas to cancel. In "pick pivot" mode the next click
 * sets the segment's arc pivot.
 */
import { create } from 'zustand';
import type { Drawing, Id, Layer, Stroke } from '../../core';
import { readTween, shapeSamples, tweenKeys } from '../../core/tween';
import type { Vec3 } from '../../curves/vec3';
import { worldToCanvas } from '../../engine/camera';
import { evaluateScene } from '../../engine/evaluate';
import { activeLayer } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { currentPairs, segmentFor, setPair } from '../tween/pairsTool';
import { setSegmentOp } from '../tween/ops';
import { registerTool, type ToolContext } from './registry';

export const PAIR_COLORS = ['#59b8ff', '#ff9f43'];

interface PairsToolState {
  /** First click: [side 0|1, stroke id]. */
  pending: [number, Id] | null;
  mode: 'pairs' | 'pivot';
  set(p: Partial<Omit<PairsToolState, 'set'>>): void;
}
export const usePairsTool = create<PairsToolState>((set) => ({ pending: null, mode: 'pairs', set: (p) => set(p) }));

interface Seg {
  layer: Layer;
  k: [Drawing, Drawing];
}

function segment(): Seg | null {
  const layer = activeLayer();
  if (!layer || !readTween(layer)) return null;
  const f = useEditor.getState().frame;
  let s = segmentFor(layer, f);
  if (!s) {
    // on the last key: show the segment that ends there
    const keys = tweenKeys(layer);
    const i = keys.findIndex((k) => k.start === f);
    if (i > 0) s = { index: i - 1, k1: keys[i - 1], k2: keys[i] };
  }
  return s ? { layer, k: [s.k1, s.k2] } : null;
}

interface Projected {
  side: number;
  id: Id;
  index: number;
  pts: [number, number][];
}

function project(ctx: ToolContext, seg: Seg): Projected[] {
  const fv = ctx.frameView();
  const out: Projected[] = [];
  seg.k.forEach((d, side) => {
    const scene = evaluateScene(docStore.doc, d.start);
    d.strokes.forEach((id, index) => {
      const s = scene.strokeById?.get(id) ?? docStore.doc.strokes.find((x) => x.id === id);
      if (!s || s.visible === false) return;
      const m = scene.strokeModel ? scene.strokeModel(s as Stroke) : null;
      const pts = shapeSamples(s.curve).samples.pts;
      const step = Math.max(1, Math.floor(pts.length / 80));
      const px: [number, number][] = [];
      for (let i = 0; i < pts.length; i += step) {
        const p = pts[i];
        const w: Vec3 = m
          ? [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]
          : p;
        const c = worldToCanvas(w, fv.vp, fv.size);
        if (c) px.push([c[0], c[1]]);
      }
      out.push({ side, id, index, pts: px });
    });
  });
  return out;
}

function nearest(list: Projected[], x: number, y: number, tol: number): Projected | null {
  let best: Projected | null = null, bd = tol;
  for (const p of list) {
    for (let i = 1; i < p.pts.length; i++) {
      const [ax, ay] = p.pts[i - 1], [bx, by] = p.pts[i];
      const dx = bx - ax, dy = by - ay;
      const L = dx * dx + dy * dy;
      const t = L > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
  }
  return best;
}

const mid = (p: Projected): [number, number] => p.pts[Math.floor(p.pts.length / 2)] ?? [0, 0];

registerTool({
  dynamic: 'tween',
  id: 'tween-pairs',
  label: 'Tween pairs',
  icon: '⇄',
  shortcut: 'Alt+Y',
  cursor: 'pointer',
  order: 95,
  workspaces: ['draw', 'animate'],
  onActivate() {
    usePairsTool.getState().set({ pending: null });
    if (!segment()) useEditor.setState({ message: 'Tween pairs: go to a frame of a tweened layer (between or on its keys)' });
  },
  onCancel() {
    usePairsTool.getState().set({ pending: null, mode: 'pairs' });
  },
  onPointerDown(e, ctx) {
    const seg = segment();
    if (!seg) return;
    const [x, y] = ctx.toCanvasPx(e);
    const st = usePairsTool.getState();
    if (st.mode === 'pivot') {
      const hit = ctx.hitSurface(x, y);
      if (hit) setSegmentOp(seg.layer.id, seg.k[0].id, { arc: { pivot: [hit.local[0], hit.local[1], hit.local[2]] } }, 'Arc pivot');
      st.set({ mode: 'pairs' });
      ctx.requestRender();
      return;
    }
    const list = project(ctx, seg);
    const hit = nearest(list, x, y, 12 * (window.devicePixelRatio || 1));
    if (!hit) return st.set({ pending: null });
    const p = st.pending;
    if (!p || p[0] === hit.side) {
      st.set({ pending: p && p[1] === hit.id ? null : [hit.side, hit.id] });
    } else {
      const a = p[0] === 0 ? p[1] : hit.id;
      const b = p[0] === 0 ? hit.id : p[1];
      setPair(seg.layer.id, seg.k[0].id, a, b);
      st.set({ pending: null });
    }
    ctx.requestRender();
  },
  drawOverlay(g, ctx) {
    const seg = segment();
    if (!seg) return;
    const dpr = window.devicePixelRatio || 1;
    const list = project(ctx, seg);
    const pending = usePairsTool.getState().pending;
    const pairs = currentPairs(seg.layer, seg.k[0].id);
    g.save();
    g.font = `${Math.round(11 * dpr)}px system-ui, sans-serif`;
    // connecting lines between paired strokes
    g.lineWidth = 1 * dpr;
    for (const pr of pairs) {
      const A = list.find((p) => p.side === 0 && p.id === pr.a), B = list.find((p) => p.side === 1 && p.id === pr.b);
      if (!A || !B) continue;
      const [ax, ay] = mid(A), [bx, by] = mid(B);
      g.strokeStyle = 'rgba(40,40,48,0.75)';
      g.lineWidth = 1.5 * dpr;
      g.setLineDash([5 * dpr, 4 * dpr]);
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
      // start-to-start tick: shows the direction pairing (reversed pairs connect start to end)
      g.setLineDash([]);
    }
    for (const p of list) {
      const paired = pairs.some((pr) => (p.side === 0 ? pr.a === p.id && pr.b : pr.b === p.id && pr.a));
      g.strokeStyle = PAIR_COLORS[p.side];
      g.lineWidth = (pending && pending[1] === p.id ? 5 : 2.5) * dpr;
      g.setLineDash(paired ? [] : [6 * dpr, 4 * dpr]);
      g.beginPath();
      p.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
      g.setLineDash([]);
      // number at the start (and a dot marking the start = direction)
      const [sx, sy] = p.pts[0] ?? [0, 0];
      g.fillStyle = PAIR_COLORS[p.side];
      g.beginPath();
      g.arc(sx, sy, 3.5 * dpr, 0, Math.PI * 2);
      g.fill();
      const pairIndex = pairs.findIndex((pr) => (p.side === 0 ? pr.a === p.id : pr.b === p.id));
      const label = `${p.index + 1}${pairIndex >= 0 && paired ? '' : '?'}`;
      g.fillStyle = 'rgba(0,0,0,0.7)';
      g.fillRect(sx + 5 * dpr, sy - 15 * dpr, g.measureText(label).width + 6 * dpr, 14 * dpr);
      g.fillStyle = PAIR_COLORS[p.side];
      g.fillText(label, sx + 8 * dpr, sy - 4 * dpr);
    }
    const pivot = readTween(seg.layer)?.segments?.[seg.k[0].id]?.arc?.pivot;
    if (pivot) {
      const sc = evaluateScene(docStore.doc, seg.k[0].start);
      const first = docStore.doc.strokes.find((s) => s.id === seg.k[0].strokes[0]);
      const m = first && sc.strokeModel ? sc.strokeModel(first) : null;
      const w: Vec3 = m ? [m[0] * pivot[0] + m[4] * pivot[1] + m[8] * pivot[2] + m[12], m[1] * pivot[0] + m[5] * pivot[1] + m[9] * pivot[2] + m[13], m[2] * pivot[0] + m[6] * pivot[1] + m[10] * pivot[2] + m[14]] : pivot;
      const c = worldToCanvas(w, ctx.frameView().vp, ctx.frameView().size);
      if (c) {
        g.strokeStyle = '#ffc857';
        g.lineWidth = 2 * dpr;
        g.beginPath();
        g.moveTo(c[0] - 8 * dpr, c[1]);
        g.lineTo(c[0] + 8 * dpr, c[1]);
        g.moveTo(c[0], c[1] - 8 * dpr);
        g.lineTo(c[0], c[1] + 8 * dpr);
        g.stroke();
      }
    }
    // legend
    const ly = g.canvas.height - 30 * dpr;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(8 * dpr, ly, 360 * dpr, 22 * dpr);
    g.fillStyle = '#ddd';
    const mode = usePairsTool.getState().mode;
    g.fillText(
      mode === 'pivot' ? 'Click the arc pivot (Esc cancels)' : `Key ${seg.k[0].start} (blue) → key ${seg.k[1].start} (orange): click one, then its partner`,
      14 * dpr, ly + 15 * dpr,
    );
    g.restore();
  },
});
