/**
 * Dope sheet (spec "keys" > Dope sheet feature list). Canvas-drawn key area with an HTML row list.
 *
 * Mouse: click / Shift-click (add) / Ctrl-click (toggle) keys; drag empty space to box select;
 * drag keys to move (snaps to frames, keys, markers and the playhead; hold Shift while dragging to
 * invert snapping); Alt-drag duplicates; the selection box's side handles scale timing about the
 * other end (Ctrl: about the playhead). Summary dots select/move every key beneath on that frame.
 * Ruler: click/drag to scrub. Wheel over the ruler / keys zooms time at the cursor (Ctrl+wheel and
 * trackpad pinch too), Shift+wheel pans time, wheel over the row names scrolls rows; middle-drag pans. Keys: Delete, arrows nudge (Shift x10), Ctrl+C/X/V, Ctrl+Shift+V paste replace,
 * Ctrl+Alt+V paste reversed, Ctrl+D duplicate, Ctrl+A select all, F frame selection, Home frame all,
 * M toggle a local snap marker at the playhead (project markers from the Frames panel also snap).
 */
import { useSharedKeyAxis, useTimeArea, useTimeWheel } from '../frames/timeView';
import { useEffect, useRef, useState } from 'react';
import './keys.css';
import type { Track } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import {
  copySelectedKeys, deleteSelectedKeys, handleKeyShortcut, pasteAtPlayhead, runKeyOp, selectionTimeRange, shownObjects, staggerSelected,
} from './keyActions';
import { useKeys } from './keyStore';
import { buildRows, keyColor, keyTimes, type Row } from './model';
import { effectsReachingStroke } from '../effects/effects';
import { currentScene } from '../viewport3d/sceneCache';
import { duplicateKeys, moveKeys, scaleKeys, tracksEdit } from './ops';
import {
  drawFrameGrid, drawPlayhead, drawRuler, fitCanvas, frameToX, readColors, snapFrame, xToFrame, type TimeAxis,
} from './timeRuler';

const ROW_H = 20;
const RULER_H = 18;
const NAMES_W = 230;

type Drag =
  | { kind: 'move'; x0: number; ids: Set<string>; dup: boolean; anchorT: number }
  | { kind: 'box'; x0: number; y0: number; x1: number; y1: number; mode: 'replace' | 'add' | 'toggle' }
  | { kind: 'scale'; pivot: number; edge: number; x0: number }
  | { kind: 'scrub' }
  | { kind: 'pan'; x0: number; y0: number; axis: TimeAxis; scroll: number };

interface Dot {
  x: number;
  y: number;
  ids: string[];
  t: number;
}

export function DopeSheet() {
  const revision = useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  const selection = useEditor((s) => s.selection);
  const ks = useKeys();
  const wrapRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 400, h: 200 });
  const [axis, setAxis] = useSharedKeyAxis();
  const [scroll, setScroll] = useState(0);
  const [stagger, setStagger] = useState(4);
  const drag = useRef<Drag | null>(null);
  const [, force] = useState(0);
  const dots = useRef<{ row: Row; dots: Dot[] }[]>([]);
  useTimeArea(wrapRef);
  useTimeWheel(wrapRef, 'dopesheet');

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(50, el.clientWidth), h: Math.max(40, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const objects = shownObjects();
  const rows = buildRows(docStore.doc, {
    objects, collapsed: ks.collapsed, filter: ks.filter, layers: true, onlyKeyed: ks.onlyKeyed,
    effectsFor: (id) => effectsReachingStroke(docStore.doc, currentScene(), id).map((e) => ({ id: e.id, label: `${e.name} · ${e.attached}` })),
  });
  const contentH = size.h - RULER_H;
  // project markers (settings.markers, written by the Frames panel) plus any local ones
  const docMarkers = Array.isArray(docStore.doc.settings.markers) ? (docStore.doc.settings.markers as { frame?: number }[]).map((m) => Number(m?.frame)).filter(Number.isFinite) : [];
  const markers = [...ks.markers, ...docMarkers];

  // ---- draw
  useEffect(() => {
    const c = canvasRef.current, r = rulerRef.current;
    if (!c || !r) return;
    const colors = readColors(c);
    const gr = fitCanvas(r, size.w, RULER_H);
    drawRuler(gr, axis, size.w, RULER_H, frame, colors);
    gr.fillStyle = colors.key;
    for (const m of markers) gr.fillRect(frameToX(axis, m) - 1, RULER_H - 6, 3, 6);
    const g = fitCanvas(c, size.w, contentH);
    g.clearRect(0, 0, size.w, contentH);
    drawFrameGrid(g, axis, size.w, contentH, colors, docStore.doc.settings.frames);
    const out: { row: Row; dots: Dot[] }[] = [];
    rows.forEach((row, i) => {
      const y = i * ROW_H - scroll;
      if (y > contentH || y + ROW_H < 0) {
        out.push({ row, dots: [] });
        return;
      }
      g.fillStyle = row.kind === 'summary' ? 'rgba(255,255,255,0.06)' : row.kind === 'object' ? 'rgba(255,255,255,0.035)' : 'transparent';
      g.fillRect(0, y, size.w, ROW_H);
      g.strokeStyle = 'rgba(255,255,255,0.04)';
      g.beginPath();
      g.moveTo(0, y + ROW_H - 0.5);
      g.lineTo(size.w, y + ROW_H - 0.5);
      g.stroke();
      const cy = y + ROW_H / 2;
      const rowDots: Dot[] = [];
      if (row.kind === 'layer') {
        // frame-by-frame drawings as blocks (a key on frame f sits in the middle of cell f)
        const layer = docStore.doc.layers.find((l) => l.id === row.layerId);
        for (const dr of layer?.drawings ?? []) {
          const x0 = frameToX(axis, dr.start - 0.5), x1 = frameToX(axis, dr.start + dr.length - 0.5);
          if (x1 < 0 || x0 > size.w) continue;
          g.fillStyle = dr.strokes.length ? 'rgba(122,167,216,0.45)' : 'rgba(122,167,216,0.15)';
          g.fillRect(x0 + 1, y + 3, Math.max(1, x1 - x0 - 2), ROW_H - 6);
          g.fillStyle = '#9cc3ee';
          g.fillRect(x0 + 1, y + 3, 2, ROW_H - 6);
        }
      } else if (row.track) {
        const tr = row.track;
        const keys = tr.keys;
        keys.forEach((k, j) => {
          const x = frameToX(axis, k.t);
          if (k.out === 'stepped' && keys[j + 1]) {
            g.fillStyle = 'rgba(255,106,95,0.35)';
            g.fillRect(x, cy - 3, frameToX(axis, keys[j + 1].t) - x, 6);
          }
          rowDots.push({ x, y: cy, ids: k.id ? [k.id] : [], t: k.t });
        });
        for (const [j, d] of rowDots.entries()) {
          const k = keys[j];
          const s = !!k.id && ks.selected.has(k.id);
          drawDiamond(g, d.x, cy, 5, s ? colors.key : keyColor(k), s, tr.mute ? 0.35 : 1, k.weighted);
        }
      } else {
        for (const kt of keyTimes(row.tracks)) {
          const x = frameToX(axis, kt.t);
          const all = kt.ids.length > 0 && kt.ids.every((id) => ks.selected.has(id));
          const some = kt.ids.some((id) => ks.selected.has(id));
          rowDots.push({ x, y: cy, ids: kt.ids, t: kt.t });
          g.fillStyle = all ? colors.key : some ? '#c9a24a' : row.kind === 'summary' ? '#e6e6e6' : '#a8a8a8';
          g.beginPath();
          g.arc(x, cy, row.kind === 'summary' ? 4.5 : 3.5, 0, Math.PI * 2);
          g.fill();
        }
      }
      out.push({ row, dots: rowDots });
    });
    dots.current = out;
    // scale box
    const range = selectionTimeRange();
    if (range && range[1] - range[0] > 1e-6) {
      const x0 = frameToX(axis, range[0]) - 7, x1 = frameToX(axis, range[1]) + 7;
      g.strokeStyle = colors.key;
      g.setLineDash([3, 3]);
      g.strokeRect(x0 + 0.5, 0.5, x1 - x0, contentH - 1);
      g.setLineDash([]);
      g.fillStyle = colors.key;
      g.fillRect(x0 - 2, contentH / 2 - 10, 4, 20);
      g.fillRect(x1 - 2, contentH / 2 - 10, 4, 20);
    }
    const d = drag.current;
    if (d?.kind === 'box') {
      g.fillStyle = 'rgba(89,195,224,0.12)';
      g.strokeStyle = colors.accent;
      const bx = Math.min(d.x0, d.x1), by = Math.min(d.y0, d.y1);
      g.fillRect(bx, by, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      g.strokeRect(bx + 0.5, by + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }
    for (const m of markers) {
      g.strokeStyle = 'rgba(242,179,61,0.4)';
      g.beginPath();
      g.moveTo(frameToX(axis, m) + 0.5, 0);
      g.lineTo(frameToX(axis, m) + 0.5, contentH);
      g.stroke();
    }
    drawPlayhead(g, axis, contentH, frame, colors);
  });

  // ---- interaction helpers
  const local = (e: { clientX: number; clientY: number }, el: Element) => {
    const r = el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const hitDot = (x: number, y: number): Dot | null => {
    for (const r of dots.current) for (const d of r.dots) if (Math.abs(d.x - x) <= 6 && Math.abs(d.y - y) <= 7) return d;
    return null;
  };
  const snapCandidates = (exclude: Set<string>) => {
    const c: number[] = [frame, ...markers];
    for (const t of docStore.doc.tracks) for (const k of t.keys) if (!(k.id && exclude.has(k.id))) c.push(k.t);
    return c;
  };
  const frameAll = () => {
    const ts = rows.flatMap((r) => r.tracks.flatMap((t) => t.keys.map((k) => k.t)));
    const t0 = Math.min(0, ...ts), t1 = Math.max(docStore.doc.settings.frames, ...ts);
    const ppf = (size.w - 30) / Math.max(1, t1 - t0);
    setAxis({ ppf, start: t0 - 15 / ppf });
  };
  const frameSel = () => {
    const r = selectionTimeRange();
    if (!r) return frameAll();
    const ppf = Math.min(60, (size.w - 60) / Math.max(1, r[1] - r[0]));
    setAxis({ ppf, start: r[0] - 30 / ppf });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const el = e.currentTarget;
    el.focus();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const [x, y] = local(e, el);
    if (e.button === 1) {
      drag.current = { kind: 'pan', x0: x, y0: y, axis, scroll };
      return;
    }
    if (e.button !== 0) return;
    const range = selectionTimeRange();
    if (range && range[1] - range[0] > 1e-6) {
      const x0 = frameToX(axis, range[0]) - 7, x1 = frameToX(axis, range[1]) + 7;
      const onLeft = Math.abs(x - x0) < 5, onRight = Math.abs(x - x1) < 5;
      if (onLeft || onRight) {
        const pivot = e.ctrlKey ? frame : onLeft ? range[1] : range[0];
        drag.current = { kind: 'scale', pivot, edge: onLeft ? range[0] : range[1], x0: x };
        docStore.beginGesture('Scale keys');
        return;
      }
    }
    const d = hitDot(x, y);
    if (d) {
      const st = useKeys.getState();
      const isSel = d.ids.length > 0 && d.ids.every((id) => st.selected.has(id));
      if (e.ctrlKey || e.metaKey) st.select(d.ids, isSel ? 'remove' : 'add');
      else if (e.shiftKey) st.select(d.ids, 'add');
      else if (!isSel) st.select(d.ids);
      drag.current = { kind: 'move', x0: x, ids: new Set(useKeys.getState().selected), dup: e.altKey, anchorT: d.t };
      docStore.beginGesture(e.altKey ? 'Duplicate keys' : 'Move keys');
      return;
    }
    drag.current = { kind: 'box', x0: x, y0: y, x1: x, y1: y, mode: e.ctrlKey ? 'toggle' : e.shiftKey ? 'add' : 'replace' };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = local(e, e.currentTarget);
    if (d.kind === 'pan') {
      setAxis({ ...d.axis, start: d.axis.start - (x - d.x0) / d.axis.ppf });
      setScroll(Math.max(0, d.scroll - (y - d.y0)));
      return;
    }
    if (d.kind === 'box') {
      d.x1 = x;
      d.y1 = y;
      force((n) => n + 1);
      return;
    }
    const snapOn = ks.snap !== e.shiftKey;
    if (d.kind === 'move') {
      const target = snapFrame(d.anchorT + (x - d.x0) / axis.ppf, axis, { frames: snapOn, candidates: snapOn ? snapCandidates(d.ids) : [] });
      const dt = target - d.anchorT;
      docStore.cancelGesture();
      docStore.beginGesture(d.dup ? 'Duplicate keys' : 'Move keys');
      let moved = d.ids;
      docStore.execute(tracksEdit(d.dup ? 'Duplicate keys' : 'Move keys', (doc) => {
        if (d.dup) moved = new Set(duplicateKeys(doc, d.ids).values());
        moveKeys(doc, moved, dt, ks.ripple);
      }));
      if (d.dup) useKeys.getState().select(moved);
      requestRender();
      return;
    }
    if (d.kind === 'scale') {
      const newEdge = snapFrame(d.edge + (x - d.x0) / axis.ppf, axis, { frames: snapOn, candidates: [] });
      const span = d.edge - d.pivot;
      if (Math.abs(span) < 1e-6) return;
      const factor = (newEdge - d.pivot) / span;
      if (Math.abs(factor) < 1e-3) return;
      const ids = new Set(useKeys.getState().selected);
      docStore.cancelGesture();
      docStore.beginGesture('Scale keys');
      docStore.execute(tracksEdit('Scale keys', (doc) => scaleKeys(doc, ids, d.pivot, factor, ks.ripple)));
      requestRender();
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'move' || d.kind === 'scale') docStore.endGesture();
    if (d.kind === 'box') {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      const ids: string[] = [];
      for (const r of dots.current) for (const dot of r.dots) if (dot.x >= x0 - 4 && dot.x <= x1 + 4 && dot.y >= y0 - 4 && dot.y <= y1 + 4) ids.push(...dot.ids);
      if (Math.abs(d.x1 - d.x0) < 3 && Math.abs(d.y1 - d.y0) < 3) {
        if (d.mode === 'replace') useKeys.getState().select([]);
      } else useKeys.getState().select(ids, d.mode);
    }
    force((n) => n + 1);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const ne = e.nativeEvent;
    if (ne.key === 'Escape' && drag.current) {
      docStore.cancelGesture();
      drag.current = null;
    } else if (handleKeyShortcut(ne)) {
      /* handled */
    } else if (ne.key === 'f' || ne.key === 'F') frameSel();
    else if (ne.key === 'Home') frameAll();
    else if (ne.key === 'm' || ne.key === 'M') {
      const f = Math.round(useEditor.getState().frame);
      const m = ks.markers.includes(f) ? ks.markers.filter((x) => x !== f) : [...ks.markers, f];
      ks.set({ markers: m });
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // wheel over the row names scrolls rows (the time area's wheel is frames/timeView.ts useTimeWheel)
  const onWheel = (e: React.WheelEvent) => {
    setScroll((s) => Math.max(0, Math.min(Math.max(0, rows.length * ROW_H - contentH + ROW_H), s + e.deltaY * 0.5)));
  };

  // ruler scrub
  const scrubTo = (e: React.PointerEvent) => {
    const [x] = local(e, e.currentTarget);
    const f = xToFrame(axis, x);
    useEditor.getState().setFrame(e.shiftKey ? Math.max(0, f) : Math.max(0, Math.round(f)));
  };

  const toggleRowFlag = (row: Row, flag: 'mute' | 'lock' | 'solo') => {
    const ids = new Set(row.tracks.map((t) => t.id));
    const on = !row.tracks.every((t) => t[flag] === true);
    runKeyOp(`${flag} ${row.label}`, (doc) => {
      for (const t of doc.tracks) if (ids.has(t.id)) {
        if (on) (t as Track)[flag] = true;
        else delete (t as Track)[flag];
      }
    });
  };

  const toggleCollapse = (row: Row) => {
    const c = new Set(ks.collapsed);
    c.has(row.id) ? c.delete(row.id) : c.add(row.id);
    ks.set({ collapsed: c });
  };

  void revision;
  void selection;
  return (
    <div className="pd-keys">
      <div className="pd-keys-toolbar">
        <span className="pd-tgroup">
        <label title="Auto key: changing an animated property sets a key"><input type="checkbox" checked={ks.autoKey} onChange={(e) => ks.set({ autoKey: e.target.checked })} /> Auto key</label>
        <label title="Auto key also keys properties that are not animated yet"><input type="checkbox" checked={ks.autoKeyAll} onChange={(e) => ks.set({ autoKeyAll: e.target.checked })} /> any</label>
        </span>
        <span className="pd-tgroup">
        <label title="Snap to frames, keys, markers and playhead (hold Shift while dragging to invert)"><input type="checkbox" checked={ks.snap} onChange={(e) => ks.set({ snap: e.target.checked })} /> Snap</label>
        <label title="Ripple: moving or scaling keys pushes later keys along"><input type="checkbox" checked={ks.ripple} onChange={(e) => ks.set({ ripple: e.target.checked })} /> Ripple</label>
        </span>
        <span className="pd-tgroup">
        <button onClick={() => copySelectedKeys()} title="Copy (Ctrl+C)">Copy</button>
        <button onClick={() => pasteAtPlayhead()} title="Paste at playhead (Ctrl+V)">Paste</button>
        <select className="pd-select" value="" onChange={(e) => {
          const v = e.target.value;
          if (v === 'replace') pasteAtPlayhead({ replace: true });
          else if (v === 'reversed') pasteAtPlayhead({ reversed: true });
          else if (v === 'objects') pasteAtPlayhead({ toSelection: true });
          e.target.value = '';
        }}>
          <option value="">Paste…</option>
          <option value="replace">Paste and replace range</option>
          <option value="reversed">Paste reversed</option>
          <option value="objects">Paste onto selected objects</option>
        </select>
        <button onClick={deleteSelectedKeys} title="Delete keys (Delete)">Delete</button>
        </span>
        <span className="pd-tgroup">
        <button onClick={() => staggerSelected(stagger)} title="Offset the selected keys of each object by N frames, in selection order">Stagger</button>
        <input className="pd-num-small" type="number" value={stagger} onChange={(e) => setStagger(Number(e.target.value) || 0)} title="Frames per object" />
        </span>
        <span className="pd-tgroup">
        <button onClick={() => ks.set({ pinned: [...new Set([...ks.pinned, ...useEditor.getState().selection])] })} title="Keep the selected objects in the dope sheet">Pin</button>
        <button onClick={() => ks.set({ pinned: [] })} title="Unpin all">Unpin</button>
        <input className="pd-text pd-keys-filter" placeholder="Filter properties" value={ks.filter} onChange={(e) => ks.set({ filter: e.target.value })} />
        <label title="Show only the selected (and pinned) objects; off lists every animated object"><input type="checkbox" checked={ks.onlySelected} onChange={(e) => ks.set({ onlySelected: e.target.checked })} /> Only selected</label>
        <label title="Hide objects that have no keys"><input type="checkbox" checked={ks.onlyKeyed} onChange={(e) => ks.set({ onlyKeyed: e.target.checked })} /> Only keyed</label>
        <button onClick={frameAll} title="Frame all (Home)">All</button>
      </span>
      </div>
      <div className="pd-keys-main">
        <div className="pd-keys-names" style={{ width: NAMES_W }}>
          <div style={{ height: RULER_H }} className="pd-keys-names-head">{objects.length ? `${objects.length} object(s)` : 'Select or pin objects'}</div>
          <div className="pd-keys-names-list" onWheel={onWheel}>
            <div style={{ transform: `translateY(${-scroll}px)` }}>
              {rows.map((row) => (
                <div key={row.id} className={`pd-keys-row pd-keys-${row.kind}`} style={{ height: ROW_H, paddingLeft: 4 + row.depth * 12 }}>
                  {row.parent ? (
                    <button className="pd-keys-tw" onClick={() => toggleCollapse(row)}>{ks.collapsed.has(row.id) !== !!row.invertCollapse ? '▸' : '▾'}</button>
                  ) : <span className="pd-keys-tw" />}
                  {row.kind === 'prop' || row.kind === 'comp' ? <span className="pd-keys-swatch" style={{ background: row.color }} /> : null}
                  <span
                    className="pd-keys-label"
                    title={row.kind === 'effect' ? 'Click: select this effect (Inspector, its keys)' : 'Click: select all keys on this row'}
                    onClick={(e) => row.kind === 'effect' && row.target
                      ? useEditor.getState().setSelection([row.target])
                      : useKeys.getState().select(row.tracks.flatMap((t) => t.keys.map((k) => k.id!).filter(Boolean)), e.shiftKey ? 'add' : 'replace')}
                  >
                    {row.label}
                  </span>
                  {row.kind !== 'summary' && row.tracks.length ? (
                    <span className="pd-keys-flags">
                      {(['mute', 'solo', 'lock'] as const).map((f) => (
                        <button key={f} className={row.tracks.every((t) => t[f]) ? 'on' : ''} title={f} onClick={() => toggleRowFlag(row, f)}>
                          {f === 'mute' ? 'M' : f === 'solo' ? 'S' : 'L'}
                        </button>
                      ))}
                    </span>
                  ) : null}
                  {row.kind === 'object' && row.target ? (
                    <button
                      className={`pd-keys-pin ${ks.pinned.includes(row.target) ? 'on' : ''}`}
                      title="Pin"
                      onClick={() => ks.set({ pinned: ks.pinned.includes(row.target!) ? ks.pinned.filter((p) => p !== row.target) : [...ks.pinned, row.target!] })}
                    >
                      ⚲
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="pd-keys-area" ref={wrapRef}>
          <canvas
            ref={rulerRef}
            className="pd-keys-ruler"
            onPointerDown={(e) => {
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                /* ignore */
              }
              drag.current = { kind: 'scrub' };
              scrubTo(e);
            }}
            onPointerMove={(e) => drag.current?.kind === 'scrub' && scrubTo(e)}
            onPointerUp={() => (drag.current = null)}
          />
          <canvas
            ref={canvasRef}
            tabIndex={0}
            className="pd-keys-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
    </div>
  );
}

function drawDiamond(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, selected: boolean, alpha: number, weighted?: boolean) {
  g.globalAlpha = alpha;
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.strokeStyle = selected ? '#fff' : weighted ? '#b48cff' : 'rgba(0,0,0,0.6)';
  g.lineWidth = selected || weighted ? 1.5 : 1;
  g.stroke();
  g.globalAlpha = 1;
}
