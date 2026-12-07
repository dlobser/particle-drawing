/**
 * Curve view (spec "keys" > Curve view feature list). Shares key selection with the dope sheet.
 *
 * Left: rows (click to choose which curves show; nothing chosen = all). Canvas: value over time.
 * Drag keys to move (Shift locks to the dominant axis); drag tangent handles of selected keys
 * (broken keys move one side; weighted keys also change handle length); drag empty space to box
 * select, then the transform box's handles scale time (sides) or value (top/bottom), inside moves.
 * Double-click a curve inserts a key without changing its shape. Wheel zooms time at the cursor (as in
 * every Timeline tab), Ctrl+wheel zooms values at the cursor, Shift+wheel pans time; wheel over the
 * curve list scrolls it; middle-drag pans. A frame all, F frame selection. When the set of shown curves
 * changes, the value axis frames their keys (strokes move in hundreds of units, colours in 0..1).
 *
 * Shape keys (track path `shape`) graph their timing (curveData.ts): value = key index, keys move in time
 * only, their colour is their type (Shape key type list in the toolbar), inner keys' handles set a custom
 * speed. Value tools, typed values and double-click insert leave them alone.
 */
import { useSharedKeyAxis, useTimeArea, useTimeWheel } from '../frames/timeView';
import { useEffect, useRef, useState } from 'react';
import type { Track } from '../../core';
import { isShapeTrack, setShapeKeyType, shapeKeyType } from '../../core/tween/shapeKeys';
import { TWEEN_KEY_TYPES, type TweenKeyType } from '../../curves/tweenTiming';
import { curveValueAt, graphCurves, keyGraphValue, setShapeKeySlope, shapeKeyHandleSlope, valueRange, type GraphCurve } from './curveData';
import { drivenValueAt, isDriven } from '../../core/drivers';
import { evaluateTrackObject, EXTRAPOLATIONS, keySlope, type Extrapolation, type Keyframe, type TrackLike } from '../../curves/keyframes';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { handleKeyShortcut, runKeyOp, shownObjects } from './keyActions';
import { useKeys } from './keyStore';
import { buildRows, keyColor, type Row } from './model';
import {
  applyEase, bakeKeys, EASE_PRESETS, insertKeyPreserving, noiseKeys, offsetValues, scaleValues, selectedKeys, setTangents,
  simplifyKeys, smoothKeys, tracksEdit, type EasePreset, type TangentChoice,
} from './ops';
import { drawFrameGrid, drawPlayhead, drawRuler, fitCanvas, frameToX, niceStep, readColors, snapFrame, xToFrame, type TimeAxis } from './timeRuler';

const RULER_H = 18;
const LIST_W = 190;

type Curve = GraphCurve;
const SHAPE_TYPE_LABEL: Record<TweenKeyType, string> = { smooth: 'Smooth', linear: 'Linear', flat: 'Flat', hold: 'Hold', custom: 'Custom' };
interface VAxis {
  /** value at y = 0 (top) */
  top: number;
  /** pixels per value unit */
  ppv: number;
}
type Handle = { track: Track; index: number; comp: number; side: 'in' | 'out'; x: number; y: number };
type Drag =
  | { kind: 'move'; x0: number; y0: number; snap: Map<string, { t: number; v: Keyframe['v'] }>; comp: Map<string, number> }
  | { kind: 'handle'; h: Handle }
  | { kind: 'box'; x0: number; y0: number; x1: number; y1: number; add: boolean }
  | { kind: 'xform'; edge: 'l' | 'r' | 't' | 'b'; x0: number; y0: number; box: { t0: number; t1: number; v0: number; v1: number }; snap: Map<string, { t: number; v: Keyframe['v'] }>; comp: Map<string, number> }
  | { kind: 'pan'; x0: number; y0: number; a: TimeAxis; v: VAxis }
  | { kind: 'scrub' };

const getV = (v: Keyframe['v'], c: number) => (typeof v === 'number' ? v : v[c] ?? 0);
const setV = (v: Keyframe['v'], c: number, x: number): Keyframe['v'] => (typeof v === 'number' ? x : v.map((y, i) => (i === c ? x : y)));

export function CurveView() {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  useEditor((s) => s.selection);
  const ks = useKeys();
  const wrapRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 400, h: 200 });
  const [axis, setAxis] = useSharedKeyAxis();
  const [vax, setVax] = useState<VAxis>({ top: 1.2, ppv: 100 });
  const [param, setParam] = useState(0.02);
  const drag = useRef<Drag | null>(null);
  const handles = useRef<Handle[]>([]);
  const [, force] = useState(0);
  useTimeArea(wrapRef);
  // wheel: time zoom / Shift pan (shared mapping); Ctrl+wheel: value zoom about the value under the cursor
  useTimeWheel(wrapRef, 'curves', (factor, e) => {
    const c = canvasRef.current;
    if (!c) return;
    const y = e.clientY - c.getBoundingClientRect().top;
    setVax((va) => {
      const v = va.top - y / va.ppv;
      const ppv = Math.max(1e-4, va.ppv * factor);
      return { ppv, top: v + y / ppv };
    });
  });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(50, el.clientWidth), h: Math.max(40, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows = buildRows(docStore.doc, { objects: shownObjects(), collapsed: new Set(), filter: ks.filter });
  const chosen = new Set(ks.curveTracks);
  const leafRows = rows.filter((r) => r.track);
  const visibleTracks = leafRows.filter((r) => !chosen.size || r.tracks.some((t) => chosen.has(t.id)));
  // value tracks (one curve per component) and shape-key timing curves (curveData.ts)
  const curves: Curve[] = graphCurves(leafRows, chosen);
  const H = size.h - RULER_H;
  const norm = ks.normalized;
  /** Value on the graph of key `index` of a curve (shape keys: their index). */
  const keyVal = (c: Curve, index: number) => keyGraphValue(c, index);

  // frame the value axis on the shown curves whenever the set of curves changes (or Norm toggles)
  const curveSig = `${norm ? 'n' : ''}${curves.map((c) => `${c.track.id}:${c.comp}`).join(',')}`;
  const framedSig = useRef('');
  useEffect(() => {
    if (framedSig.current === curveSig || H < 20) return;
    framedSig.current = curveSig;
    const r = valueRange(curves, norm);
    if (!r) return;
    const ppv = Math.max(1e-4, (H - 40) / (r[1] - r[0]));
    setVax({ ppv, top: r[1] + 20 / ppv });
  });
  const valToY = (cv: Curve, v: number) => {
    const vv = norm ? (v - cv.lo) / (cv.hi - cv.lo) : v;
    return (vax.top - vv) * vax.ppv;
  };
  const yToVal = (cv: Curve, y: number) => {
    const vv = vax.top - y / vax.ppv;
    return norm ? cv.lo + vv * (cv.hi - cv.lo) : vv;
  };
  const curveFor = (tr: Track, c: number) => curves.find((x) => x.track === tr && x.comp === c);

  // ---- draw
  useEffect(() => {
    const cv = canvasRef.current, rc = rulerRef.current;
    if (!cv || !rc) return;
    const colors = readColors(cv);
    drawRuler(fitCanvas(rc, size.w, RULER_H), axis, size.w, RULER_H, frame, colors);
    const g = fitCanvas(cv, size.w, H);
    g.clearRect(0, 0, size.w, H);
    drawFrameGrid(g, axis, size.w, H, colors);
    // value grid
    const vstep = niceStep(30 / vax.ppv);
    g.fillStyle = colors.muted;
    g.font = '10px system-ui, sans-serif';
    for (let v = Math.floor((vax.top - H / vax.ppv) / vstep) * vstep; v <= vax.top; v += vstep) {
      const y = Math.round((vax.top - v) * vax.ppv) + 0.5;
      g.strokeStyle = Math.abs(v) < 1e-9 ? 'rgba(255,255,255,0.18)' : colors.grid;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(size.w, y);
      g.stroke();
      if (!norm) g.fillText(String(+v.toFixed(4)), 3, y - 2);
    }
    const hs: Handle[] = [];
    for (const c of curves) {
      const tl = c.track as TrackLike;
      // buffer curve
      const buf = c.shape ? undefined : ks.buffer.get(c.track.id);
      if (buf?.length) plot(g, size.w, (t) => valToY(c, getV(evaluateTrackObject({ ...tl, keys: buf }, t)!, c.comp)), axis, 'rgba(180,180,180,0.45)', [4, 4]);
      if (!c.track.keys.length) continue;
      plot(g, size.w, (t) => valToY(c, curveValueAt(c, t)), axis, c.track.mute ? 'rgba(150,150,150,0.5)' : c.color);
      // driven result over the keyed curve (spec "drivers": a second, lighter curve)
      if (!c.shape && isDriven(docStore.doc, c.track.target, c.track.path)) {
        const dd = docStore.doc;
        plot(g, size.w, (t) => {
          const r = drivenValueAt(dd, c.track.target, c.track.path, t).value;
          return typeof r === 'number' ? valToY(c, r) : valToY(c, getV(evaluateTrackObject(tl, t)!, c.comp));
        }, axis, 'rgba(201,160,255,0.6)');
      }
      if (ks.speedOverlay) {
        const eps = 0.05;
        plot(g, size.w, (t) => H - 4 - Math.abs(curveValueAt(c, t + eps) - curveValueAt(c, t - eps)) / (2 * eps) * vax.ppv * 4, axis, 'rgba(255,255,255,0.35)', [2, 3]);
      }
      const keys = c.track.keys;
      keys.forEach((k, i) => {
        const x = frameToX(axis, k.t), y = valToY(c, keyVal(c, i));
        const s = !!k.id && ks.selected.has(k.id);
        if (s) {
          for (const side of ['in', 'out'] as const) {
            const nb = keys[side === 'in' ? i - 1 : i + 1];
            if (!nb || (side === 'out' && k.out === 'stepped')) continue;
            const dt = Math.abs(nb.t - k.t);
            const weighted = !c.shape && k.weighted;
            const w = weighted ? (side === 'in' ? k.inWeight : k.outWeight) ?? 1 / 3 : 1 / 3;
            const sm = c.shape ? shapeKeyHandleSlope(keys, i, side) : null;
            if (c.shape && sm === null) continue;
            const m = c.shape ? sm! : keySlope(keys, i, side, c.comp);
            const sgn = side === 'in' ? -1 : 1;
            let hx = frameToX(axis, k.t + sgn * w * dt), hy = valToY(c, keyVal(c, i) + sgn * m * w * dt);
            if (!weighted) {
              // fixed on-screen length for unweighted handles
              const L = Math.hypot(hx - x, hy - y) || 1;
              hx = x + ((hx - x) / L) * 40;
              hy = y + ((hy - y) / L) * 40;
            }
            g.strokeStyle = 'rgba(255,255,255,0.6)';
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(hx, hy);
            g.stroke();
            g.fillStyle = k.broken ? '#ff9f5a' : '#fff';
            g.beginPath();
            g.arc(hx, hy, 3.5, 0, Math.PI * 2);
            g.fill();
            hs.push({ track: c.track, index: i, comp: c.comp, side, x: hx, y: hy });
          }
        }
        // shape keys: filled with their type colour (as in the dope sheet), diamonds
        g.fillStyle = s ? colors.key : c.shape ? keyColor(k) : c.color;
        g.strokeStyle = '#000';
        if (c.shape) {
          g.beginPath();
          g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.closePath();
          g.fill();
          g.stroke();
        } else {
          g.fillRect(x - 3.5, y - 3.5, 7, 7);
          g.strokeRect(x - 3.5, y - 3.5, 7, 7);
        }
      });
    }
    handles.current = hs;
    // transform box
    const box = selBox();
    if (box && (box.t1 - box.t0 > 1e-6 || Math.abs(box.y1 - box.y0) > 2)) {
      g.strokeStyle = colors.key;
      g.setLineDash([3, 3]);
      const x0 = frameToX(axis, box.t0) - 6, x1 = frameToX(axis, box.t1) + 6, y0 = box.y0 - 6, y1 = box.y1 + 6;
      g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      g.setLineDash([]);
      g.fillStyle = colors.key;
      g.fillRect(x0 - 3, (y0 + y1) / 2 - 6, 6, 12);
      g.fillRect(x1 - 3, (y0 + y1) / 2 - 6, 6, 12);
      g.fillRect((x0 + x1) / 2 - 6, y0 - 3, 12, 6);
      g.fillRect((x0 + x1) / 2 - 6, y1 - 3, 12, 6);
    }
    const d = drag.current;
    if (d?.kind === 'box') {
      g.strokeStyle = colors.accent;
      g.strokeRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }
    drawPlayhead(g, axis, H, frame, colors);
  });

  /** Screen box of the selected keys (time range + y range). */
  function selBox() {
    const hits = selectedKeys(docStore.doc, ks.selected);
    if (hits.length < 2) return null;
    let t0 = Infinity, t1 = -Infinity, y0 = Infinity, y1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const h of hits) for (const c of curves.filter((x) => x.track === h.track)) {
      const v = keyVal(c, h.index);
      const y = valToY(c, v);
      t0 = Math.min(t0, h.key.t); t1 = Math.max(t1, h.key.t);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    return Number.isFinite(t0) ? { t0, t1, y0, y1, v0, v1 } : null;
  }

  const local = (e: { clientX: number; clientY: number }, el: Element) => {
    const r = el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const hitKey = (x: number, y: number) => {
    for (const c of curves) for (const [i, k] of c.track.keys.entries()) {
      if (Math.abs(frameToX(axis, k.t) - x) <= 5 && Math.abs(valToY(c, keyVal(c, i)) - y) <= 5) return { c, k };
    }
    return null;
  };
  const snapshotSel = () => {
    const snap = new Map<string, { t: number; v: Keyframe['v'] }>();
    const comp = new Map<string, number>();
    for (const h of selectedKeys(docStore.doc, ks.selected)) {
      snap.set(h.key.id!, { t: h.key.t, v: structuredClone(h.key.v) });
      const c = curves.find((x) => x.track === h.track);
      comp.set(h.key.id!, c?.comp ?? 0);
    }
    return { snap, comp };
  };

  const frameKeys = (onlySel: boolean) => {
    const pts: { t: number; y: number; c: Curve; v: number }[] = [];
    for (const c of curves) for (const [i, k] of c.track.keys.entries()) if (!onlySel || (k.id && ks.selected.has(k.id))) pts.push({ t: k.t, y: 0, c, v: keyVal(c, i) });
    if (!pts.length) return;
    const t0 = Math.min(...pts.map((p) => p.t)), t1 = Math.max(...pts.map((p) => p.t));
    const vs = pts.map((p) => (norm ? (p.v - p.c.lo) / (p.c.hi - p.c.lo) : p.v));
    let v0 = Math.min(...vs), v1 = Math.max(...vs);
    if (v1 - v0 < 1e-6) { v0 -= 0.5; v1 += 0.5; }
    const ppf = (size.w - 60) / Math.max(1, t1 - t0);
    setAxis({ ppf, start: t0 - 30 / ppf });
    const ppv = (H - 40) / (v1 - v0);
    setVax({ ppv, top: v1 + 20 / ppv });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const el = e.currentTarget;
    el.focus();
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const [x, y] = local(e, el);
    if (e.button === 1) { drag.current = { kind: 'pan', x0: x, y0: y, a: axis, v: vax }; return; }
    if (e.button !== 0) return;
    const h = handles.current.find((q) => Math.hypot(q.x - x, q.y - y) < 6);
    if (h) {
      drag.current = { kind: 'handle', h };
      docStore.beginGesture('Edit tangent');
      return;
    }
    const box = selBox();
    if (box) {
      const x0 = frameToX(axis, box.t0) - 6, x1 = frameToX(axis, box.t1) + 6, y0 = box.y0 - 6, y1 = box.y1 + 6;
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      const edge = Math.abs(x - x0) < 5 && Math.abs(y - my) < 8 ? 'l' : Math.abs(x - x1) < 5 && Math.abs(y - my) < 8 ? 'r'
        : Math.abs(y - y0) < 5 && Math.abs(x - mx) < 8 ? 't' : Math.abs(y - y1) < 5 && Math.abs(x - mx) < 8 ? 'b' : null;
      if (edge) {
        const s = snapshotSel();
        drag.current = { kind: 'xform', edge, x0: x, y0: y, box: { t0: box.t0, t1: box.t1, v0: box.v0, v1: box.v1 }, ...s };
        docStore.beginGesture('Scale keys');
        return;
      }
    }
    const hit = hitKey(x, y);
    if (hit) {
      const id = hit.k.id!;
      const st = useKeys.getState();
      if (e.ctrlKey) st.select([id], 'toggle');
      else if (e.shiftKey) st.select([id], 'add');
      else if (!st.selected.has(id)) st.select([id]);
      const s = { snap: new Map<string, { t: number; v: Keyframe['v'] }>(), comp: new Map<string, number>() };
      for (const hk of selectedKeys(docStore.doc, useKeys.getState().selected)) {
        s.snap.set(hk.key.id!, { t: hk.key.t, v: structuredClone(hk.key.v) });
        s.comp.set(hk.key.id!, hk.key.id === id ? hit.c.comp : curves.find((c) => c.track === hk.track)?.comp ?? 0);
      }
      drag.current = { kind: 'move', x0: x, y0: y, ...s };
      docStore.beginGesture('Move keys');
      return;
    }
    drag.current = { kind: 'box', x0: x, y0: y, x1: x, y1: y, add: e.shiftKey || e.ctrlKey };
  };

  const applySnapshot = (label: string, snap: Map<string, { t: number; v: Keyframe['v'] }>, comp: Map<string, number>, f: (s: { t: number; v: number }, c: Curve | undefined) => { t: number; v: number }) => {
    docStore.cancelGesture();
    docStore.beginGesture(label);
    docStore.execute(tracksEdit(label, (doc) => {
      for (const tr of doc.tracks) {
        if (tr.lock) continue;
        for (const k of tr.keys) {
          const s = k.id ? snap.get(k.id) : undefined;
          if (!s) continue;
          const c = comp.get(k.id!) ?? 0;
          if (isShapeTrack(tr)) {
            // shape keys move in time only (their value is their place in the order)
            k.t = f({ t: s.t, v: 0 }, undefined).t;
            continue;
          }
          const r = f({ t: s.t, v: getV(s.v, c) }, curveFor(tr, c));
          k.t = r.t;
          k.v = setV(s.v, c, r.v);
        }
      }
    }));
    requestRender();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = local(e, e.currentTarget);
    if (d.kind === 'pan') {
      setAxis({ ...d.a, start: d.a.start - (x - d.x0) / d.a.ppf });
      setVax({ ...d.v, top: d.v.top + (y - d.y0) / d.v.ppv });
    } else if (d.kind === 'box') {
      d.x1 = x;
      d.y1 = y;
      force((n) => n + 1);
    } else if (d.kind === 'move') {
      let dx = x - d.x0, dy = y - d.y0;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const dt = dx / axis.ppf;
      const snapOn = ks.snap;
      applySnapshot('Move keys', d.snap, d.comp, (s, c) => ({
        t: dx === 0 ? s.t : snapOn ? snapFrame(s.t + dt, axis, { frames: true, candidates: [frame] }) : s.t + dt,
        v: c ? yToVal(c, valToY(c, s.v) + dy) : s.v,
      }));
    } else if (d.kind === 'xform') {
      const b = d.box;
      if (d.edge === 'l' || d.edge === 'r') {
        const pivot = d.edge === 'l' ? b.t1 : b.t0, edgeT = d.edge === 'l' ? b.t0 : b.t1;
        const span = edgeT - pivot;
        if (Math.abs(span) < 1e-6) return;
        const f = (edgeT + (x - d.x0) / axis.ppf - pivot) / span;
        applySnapshot('Scale keys', d.snap, d.comp, (s) => ({ t: pivot + (s.t - pivot) * f, v: s.v }));
      } else {
        const pivot = d.edge === 't' ? b.v0 : b.v1, edgeV = d.edge === 't' ? b.v1 : b.v0;
        const span = edgeV - pivot;
        if (Math.abs(span) < 1e-9) return;
        const f = (edgeV - (y - d.y0) / vax.ppv - pivot) / span;
        applySnapshot('Scale values', d.snap, d.comp, (s) => ({ t: s.t, v: pivot + (s.v - pivot) * f }));
      }
    } else if (d.kind === 'handle') {
      const { h } = d;
      const c = curveFor(h.track, h.comp);
      if (!c) return;
      const trackId = h.track.id;
      docStore.cancelGesture();
      docStore.beginGesture('Edit tangent');
      docStore.execute(tracksEdit('Edit tangent', (doc) => {
        const tr = doc.tracks.find((t) => t.id === trackId);
        const k = tr?.keys[h.index];
        if (!tr || !k || tr.lock) return;
        if (c.shape) {
          // shape key: the handle's slope (key indices per frame) becomes a custom speed
          let dxs = x - frameToX(axis, k.t);
          dxs = h.side === 'in' ? Math.min(-1, dxs) : Math.max(1, dxs);
          setShapeKeySlope(tr.keys, h.index, h.side, (yToVal(c, y) - h.index) / (dxs / axis.ppf));
          return;
        }
        const kx = frameToX(axis, k.t), ky = valToY(c, getV(k.v, h.comp));
        let dx = x - kx;
        if (h.side === 'in') dx = Math.min(-1, dx); else dx = Math.max(1, dx);
        const vAtX = yToVal(c, y), vK = getV(k.v, h.comp);
        void ky;
        const slope = (vAtX - vK) / (dx / axis.ppf);
        const sideKeyMode = h.side === 'in' ? 'in' : 'out';
        const other = h.side === 'in' ? 'out' : 'in';
        const otherSlope = typeof k.v === 'number' ? keySlope(tr.keys, h.index, other, 0) : k.v.map((_, ci) => keySlope(tr.keys, h.index, other, ci));
        const cur = typeof k.v === 'number' ? keySlope(tr.keys, h.index, sideKeyMode, 0) : k.v.map((_, ci) => keySlope(tr.keys, h.index, sideKeyMode, ci));
        const newSide = typeof cur === 'number' ? slope : cur.map((m, ci) => (ci === h.comp ? slope : m));
        k.in = 'free';
        k.out = 'free';
        if (h.side === 'in') { k.inSlope = newSide; k.outSlope = k.broken ? otherSlope : newSide; }
        else { k.outSlope = newSide; k.inSlope = k.broken ? otherSlope : newSide; }
        if (k.weighted) {
          const nb = tr.keys[h.side === 'in' ? h.index - 1 : h.index + 1];
          if (nb) {
            const w = Math.min(1, Math.max(0.01, Math.abs(dx / axis.ppf) / Math.abs(nb.t - k.t)));
            if (h.side === 'in') k.inWeight = w; else k.outWeight = w;
          }
        }
      }));
      requestRender();
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'move' || d.kind === 'xform' || d.kind === 'handle') docStore.endGesture();
    if (d.kind === 'box') {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      if (x1 - x0 < 3 && y1 - y0 < 3) {
        if (!d.add) useKeys.getState().select([]);
      } else {
        const ids: string[] = [];
        for (const c of curves) for (const [i, k] of c.track.keys.entries()) {
          const kx = frameToX(axis, k.t), ky = valToY(c, keyVal(c, i));
          if (kx >= x0 && kx <= x1 && ky >= y0 && ky <= y1 && k.id) ids.push(k.id);
        }
        useKeys.getState().select(ids, d.add ? 'add' : 'replace');
      }
    }
    force((n) => n + 1);
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const [x, y] = local(e, e.currentTarget);
    const t = xToFrame(axis, x);
    let best: Curve | null = null, bd = 8;
    for (const c of curves) {
      if (!c.track.keys.length || c.shape) continue;
      const cy = valToY(c, curveValueAt(c, t));
      if (Math.abs(cy - y) < bd) { bd = Math.abs(cy - y); best = c; }
    }
    if (!best) return;
    const id = best.track.id;
    const tt = ks.snap ? Math.round(t) : t;
    let newId = '';
    runKeyOp('Insert key', (doc) => {
      const tr = doc.tracks.find((q) => q.id === id);
      if (tr) newId = insertKeyPreserving(tr, tt);
    });
    useKeys.getState().select([newId]);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const ne = e.nativeEvent;
    if (ne.key === 'Escape' && drag.current) { docStore.cancelGesture(); drag.current = null; }
    else if (handleKeyShortcut(ne)) { /* handled */ }
    else if (ne.key === 'a' || ne.key === 'A') frameKeys(false);
    else if (ne.key === 'f' || ne.key === 'F') frameKeys(ks.selected.size > 0);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // ---- toolbar actions
  const sel = ks.selected;
  const op = (label: string, fn: (doc: typeof docStore.doc) => void) => sel.size && runKeyOp(label, fn);
  const first = selectedKeys(docStore.doc, sel)[0];
  const firstComp = first ? curves.find((c) => c.track === first.track)?.comp ?? 0 : 0;
  const firstShape = !!first && isShapeTrack(first.track);
  const setTyped = (field: 't' | 'v', value: number) => {
    if (!first || !Number.isFinite(value) || (field === 'v' && firstShape)) return;
    const id = first.key.id;
    runKeyOp(field === 't' ? 'Set key frame' : 'Set key value', (doc) => {
      for (const tr of doc.tracks) for (const k of tr.keys) if (k.id === id) {
        if (field === 't') k.t = value;
        else k.v = setV(k.v, firstComp, value);
      }
    });
  };
  const shapeSel = selectedKeys(docStore.doc, sel).filter((h) => isShapeTrack(h.track));
  const shapeTypes = [...new Set(shapeSel.map((h) => shapeKeyType(h.key)))];
  const shapeSelType: TweenKeyType | '' = shapeTypes.length === 1 ? shapeTypes[0] : '';
  const selTracks = [...new Set(selectedKeys(docStore.doc, sel).map((h) => h.track.id))];
  const extrapTracks = selTracks.length ? selTracks : visibleTracks.map((r) => r.track!.id);
  const setExtrap = (side: 'pre' | 'post', v: Extrapolation) =>
    runKeyOp(`${side === 'pre' ? 'Before' : 'After'}: ${v}`, (doc) => {
      for (const t of doc.tracks) if (extrapTracks.includes(t.id)) t[side] = v;
    });

  return (
    <div className="pd-keys">
      <div className="pd-keys-toolbar">
        <span className="pd-tgroup">
        <select className="pd-select" value="" title="Tangents of selected keys" onChange={(e) => { const v = e.target.value as TangentChoice; e.target.value = ''; if (v) op(`Tangents: ${v}`, (d) => setTangents(d, sel, v)); }}>
          <option value="">Tangent…</option>
          {(['auto', 'autoClamped', 'smooth', 'flat', 'linear', 'stepped', 'free', 'broken', 'unified', 'weighted', 'unweighted'] as const).map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select className="pd-select" value="" title="Ease preset on the selected span" onChange={(e) => { const v = e.target.value as EasePreset; e.target.value = ''; if (v) op(`Ease ${v}`, (d) => applyEase(d, sel, v)); }}>
          <option value="">Ease…</option>
          {EASE_PRESETS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select className="pd-select" value="" title="Curve tools (amount from the field on the right)" onChange={(e) => {
          const v = e.target.value; e.target.value = '';
          if (v === 'simplify') op('Simplify', (d) => simplifyKeys(d, sel, Math.abs(param)));
          if (v === 'smooth') op('Smooth', (d) => smoothKeys(d, sel, Math.min(1, Math.abs(param) * 10 || 0.5)));
          if (v === 'bake') op('Bake keys', (d) => bakeKeys(d, sel));
          if (v === 'noise') op('Add noise', (d) => noiseKeys(d, sel, param));
          if (v === 'scale') op('Scale values', (d) => scaleValues(d, sel, 0, 1 + param));
          if (v === 'offset') op('Offset values', (d) => offsetValues(d, sel, param));
        }}>
          <option value="">Tools…</option>
          <option value="simplify">Simplify (tolerance)</option>
          <option value="smooth">Smooth</option>
          <option value="bake">Bake every frame</option>
          <option value="noise">Add noise (amplitude)</option>
          <option value="scale">Scale about 0 (1 + amount)</option>
          <option value="offset">Offset (amount)</option>
        </select>
        <input className="pd-num-small" type="number" step="0.01" value={param} onChange={(e) => setParam(Number(e.target.value))} title="Amount for curve tools" />
        </span>
        <span className="pd-tgroup">
        <label>F <input key={`t${first?.key.id}${first?.key.t}`} className="pd-num-small" defaultValue={first ? +first.key.t.toFixed(3) : ''} disabled={!first} onKeyDown={(e) => e.key === 'Enter' && setTyped('t', Number(e.currentTarget.value))} onBlur={(e) => setTyped('t', Number(e.currentTarget.value))} /></label>
        <label>V <input key={`v${first?.key.id}${String(first?.key.v)}`} className="pd-num-small" defaultValue={first && !firstShape ? +getV(first.key.v, firstComp).toFixed(4) : ''} disabled={!first || firstShape} title={firstShape ? 'A shape key has no value: move it in time, change its type' : undefined} onKeyDown={(e) => e.key === 'Enter' && setTyped('v', Number(e.currentTarget.value))} onBlur={(e) => setTyped('v', Number(e.currentTarget.value))} /></label>
        <button title="Add a key at the playhead on every shown curve" onClick={() => {
          const ids = visibleTracks.map((r) => r.track!.id);
          runKeyOp('Key shown curves', (doc) => { for (const tr of doc.tracks) if (ids.includes(tr.id) && !tr.lock && tr.keys.length) insertKeyPreserving(tr, frame); });
        }}>Key all</button>
        </span>
        {shapeSel.length ? (
          <span className="pd-tgroup">
            <select className="pd-select" value={shapeSelType} title="Type of the selected shape keys (Smooth, Linear, Flat, Hold, Custom), as in the Edit panel's Shape keys section" onChange={(e) => {
              const v = e.target.value as TweenKeyType;
              if (!v) return;
              runKeyOp(`Shape key type: ${SHAPE_TYPE_LABEL[v]}`, (d) => {
                for (const h of selectedKeys(d, sel)) if (isShapeTrack(h.track) && !h.track.lock) setShapeKeyType(h.key, v);
              });
            }}>
              {shapeSelType ? null : <option value="">Shape key type (mixed)</option>}
              {TWEEN_KEY_TYPES.map((m) => <option key={m} value={m}>Shape key: {SHAPE_TYPE_LABEL[m]}</option>)}
            </select>
          </span>
        ) : null}
        <span className="pd-tgroup">
        <select className="pd-select" value="" title="Before the first key" onChange={(e) => { const v = e.target.value as Extrapolation; e.target.value = ''; if (v) setExtrap('pre', v); }}>
          <option value="">Before…</option>
          {EXTRAPOLATIONS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select className="pd-select" value="" title="After the last key" onChange={(e) => { const v = e.target.value as Extrapolation; e.target.value = ''; if (v) setExtrap('post', v); }}>
          <option value="">After…</option>
          {EXTRAPOLATIONS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        </span>
        <span className="pd-tgroup">
        <button title="Buffer: snapshot the shown curves" onClick={() => { const b = new Map(ks.buffer); for (const r of visibleTracks) b.set(r.track!.id, structuredClone(r.track!.keys)); ks.set({ buffer: b }); }}>Snapshot</button>
        <button title="Swap the shown curves with their buffer" onClick={() => {
          const b = new Map(ks.buffer);
          runKeyOp('Swap buffer curve', (doc) => {
            for (const tr of doc.tracks) {
              const k = b.get(tr.id);
              if (!k || tr.lock) continue;
              b.set(tr.id, structuredClone(tr.keys));
              tr.keys = structuredClone(k);
            }
          });
          ks.set({ buffer: b });
        }}>Swap</button>
        <label title="Normalised view: every curve scaled to 0..1"><input type="checkbox" checked={ks.normalized} onChange={(e) => ks.set({ normalized: e.target.checked })} /> Norm</label>
        <label title="Speed overlay (slope)"><input type="checkbox" checked={ks.speedOverlay} onChange={(e) => ks.set({ speedOverlay: e.target.checked })} /> Speed</label>
        <button onClick={() => frameKeys(false)} title="Frame all (A)">All</button>
      </span>
      </div>
      <div className="pd-keys-main">
        <div className="pd-keys-names" style={{ width: LIST_W }}>
          <div style={{ height: RULER_H }} className="pd-keys-names-head">Curves {chosen.size ? `(${chosen.size})` : '(all)'}</div>
          <div className="pd-keys-names-list" style={{ overflowY: 'auto' }}>
            {rows.map((row: Row) => (
              <div key={row.id} className={`pd-keys-row pd-keys-${row.kind} ${row.tracks.length && row.tracks.every((t) => chosen.has(t.id)) ? 'pd-keys-chosen' : ''}`} style={{ height: 20, paddingLeft: 4 + row.depth * 10 }}
                onClick={(e) => {
                  const ids = row.tracks.map((t) => t.id);
                  const next = e.ctrlKey || e.shiftKey ? [...new Set([...ks.curveTracks, ...ids])] : row.kind === 'summary' ? [] : ids;
                  ks.set({ curveTracks: next });
                }}>
                {row.kind === 'prop' || row.kind === 'comp' ? <span className="pd-keys-swatch" style={{ background: row.color }} /> : null}
                <span className="pd-keys-label">{row.label}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="pd-keys-area" ref={wrapRef}>
          <canvas ref={rulerRef} className="pd-keys-ruler"
            onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } drag.current = { kind: 'scrub' }; const [x] = local(e, e.currentTarget); useEditor.getState().setFrame(Math.max(0, Math.round(xToFrame(axis, x)))); }}
            onPointerMove={(e) => { if (drag.current?.kind !== 'scrub') return; const [x] = local(e, e.currentTarget); useEditor.getState().setFrame(Math.max(0, Math.round(xToFrame(axis, x)))); }}
            onPointerUp={() => (drag.current = null)} />
          <canvas ref={canvasRef} tabIndex={0} className="pd-keys-canvas" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
            onDoubleClick={onDoubleClick} onKeyDown={onKeyDown} />
        </div>
      </div>
    </div>
  );
}

function plot(g: CanvasRenderingContext2D, w: number, yAt: (t: number) => number, a: TimeAxis, color: string, dash?: number[]) {
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  if (dash) g.setLineDash(dash);
  g.beginPath();
  for (let x = 0; x <= w; x += 2) {
    const y = yAt(xToFrame(a, x));
    if (x === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = 1;
}

