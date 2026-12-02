/**
 * "Effects" lane group in the Frames tab (below the layers, collapsible): one row per force, fluid and
 * feedback trail (editor/effects/effects.ts). The bar shows where the effect is active: its height is the
 * activity factor per frame (range, fade ramps as slopes, enabled keys), hatched where it is switched off
 * inside its range. Drag the bar to move the range, its ends to trim, the small top handles to set the fades;
 * the eye toggles enabled at the current frame; clicking a row selects the effect (Inspector, Dope sheet).
 * Rows use the shared time view (frames/timeView.ts), so they scroll and zoom with the layers.
 */
import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import {
  activityOf, effectEntries, effectFactor, effectRange, effectStatus, enabledAt, enabledKeys, setActivity, statusText, toggleEffectEnabled,
  type EffectEntry,
} from '../effects/effects';
import { useFrames } from './framesState';
import { drawPlayhead, frameToX, type TimeAxis } from './ruler';
import './effectsLanes.css';

const ROW_H = 24;
const EDGE = 5;
const OPEN_KEY = 'pd.frames.effectsOpen';

const COLORS: Record<EffectEntry['kind'], string> = { force: '#c08cff', fluid: '#4fb8e8', feedback: '#e8a94f' };

type DragMode = 'move' | 'start' | 'end' | 'fadeIn' | 'fadeOut';
interface Drag {
  mode: DragMode;
  pointerId: number;
  entry: EffectEntry;
  x0: number;
  lo: number;
  hi: number;
  fadeIn: number;
  fadeOut: number;
  moved: boolean;
}

function loadOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== '0';
  } catch {
    return true;
  }
}

const axis = (): TimeAxis => ({ scrollX: useFrames.getState().scrollX, pxPerFrame: useFrames.getState().pxPerFrame });

/** Bar geometry of an entry in canvas px. */
function geometry(e: EffectEntry, a: TimeAxis) {
  const d = docStore.doc;
  const act = activityOf(d, e);
  const [lo, hi] = effectRange(d, e);
  return {
    lo, hi, act,
    x0: frameToX(a, lo), x1: frameToX(a, hi + 1),
    xin: frameToX(a, lo + act.fadeIn), xout: frameToX(a, hi + 1 - act.fadeOut),
  };
}

export function EffectsLanes() {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  const selection = useEditor((s) => s.selection);
  const [open, setOpen] = useState(loadOpen);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const drawRef = useRef<() => void>(() => {});
  const entries = effectEntries(docStore.doc);

  const toggleOpen = () => {
    setOpen((v) => {
      try {
        localStorage.setItem(OPEN_KEY, v ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !v;
    });
  };

  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => drawRef.current());
    };
    const unsubs = [
      useEditor.subscribe((s, p) => {
        if (s.frame !== p.frame || s.revision !== p.revision || s.selection !== p.selection) schedule();
      }),
      useFrames.subscribe(schedule),
    ];
    const c = canvasRef.current;
    const ro = new ResizeObserver(schedule);
    if (c?.parentElement) ro.observe(c.parentElement);
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      unsubs.forEach((u) => u());
      ro.disconnect();
    };
  }, [open]);

  drawRef.current = () => {
    const c = canvasRef.current;
    if (!c || !c.parentElement) return;
    const list = effectEntries(docStore.doc);
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(c.parentElement.clientWidth));
    const H = Math.max(ROW_H, list.length * ROW_H);
    if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(H * dpr)) {
      c.width = Math.floor(w * dpr);
      c.height = Math.floor(H * dpr);
      c.style.height = `${H}px`;
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawLanes(g, list, w, H, axis(), useEditor.getState().frame, new Set(useEditor.getState().selection));
  };

  // ---- input
  const hit = (e: { clientX: number; clientY: number }) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const list = effectEntries(docStore.doc);
    return { x, y, entry: list[Math.floor(y / ROW_H)] as EffectEntry | undefined, yIn: y - Math.floor(y / ROW_H) * ROW_H };
  };
  const modeAt = (e: EffectEntry, x: number, yIn: number): DragMode | null => {
    const gm = geometry(e, axis());
    if (yIn < ROW_H / 2 && gm.act.fadeIn >= 0 && Math.abs(x - gm.xin) <= EDGE && gm.xin > gm.x0 + EDGE) return 'fadeIn';
    if (yIn < ROW_H / 2 && Math.abs(x - gm.xout) <= EDGE && gm.xout < gm.x1 - EDGE) return 'fadeOut';
    if (Math.abs(x - gm.x0) <= EDGE) return 'start';
    if (Math.abs(x - gm.x1) <= EDGE) return 'end';
    if (yIn < ROW_H / 2 && Math.abs(x - gm.xin) <= EDGE) return 'fadeIn';
    if (yIn < ROW_H / 2 && Math.abs(x - gm.xout) <= EDGE) return 'fadeOut';
    if (x > gm.x0 && x < gm.x1) return 'move';
    return null;
  };
  const select = (e: EffectEntry) => {
    if (e.kind === 'feedback') useEditor.setState({ activeLayerId: e.id });
    else useEditor.getState().setSelection([e.id]);
  };

  const onDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (ev.button !== 0) return;
    const { x, yIn, entry } = hit(ev);
    if (!entry) return;
    select(entry);
    const mode = modeAt(entry, x, yIn);
    if (!mode) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const gm = geometry(entry, axis());
    dragRef.current = { mode, pointerId: ev.pointerId, entry, x0: x, lo: gm.lo, hi: gm.hi, fadeIn: gm.act.fadeIn, fadeOut: gm.act.fadeOut, moved: false };
  };
  const onMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const dg = dragRef.current;
    const { x, yIn, entry } = hit(ev);
    if (!dg) {
      const m = entry ? modeAt(entry, x, yIn) : null;
      ev.currentTarget.style.cursor = m === 'move' ? 'grab' : m ? 'ew-resize' : 'default';
      return;
    }
    if (dg.pointerId !== ev.pointerId) return;
    const df = Math.round((x - dg.x0) / axis().pxPerFrame);
    if (!dg.moved && df === 0) return;
    if (!dg.moved) {
      docStore.beginGesture(dg.mode === 'move' ? 'Move effect range' : dg.mode.startsWith('fade') ? 'Effect fade' : 'Trim effect');
      dg.moved = true;
    }
    const last = docStore.doc.settings.frames - 1;
    const e = dg.entry;
    if (dg.mode === 'move') {
      const d = Math.max(-dg.lo, df);
      setActivity(e, { activeStart: dg.lo + d, activeEnd: dg.hi + d });
    } else if (dg.mode === 'start') {
      setActivity(e, { activeStart: Math.max(0, Math.min(dg.hi, dg.lo + df)), activeEnd: dg.hi });
    } else if (dg.mode === 'end') {
      const hi = Math.max(dg.lo, dg.hi + df);
      setActivity(e, { activeStart: dg.lo, activeEnd: hi > last ? -1 : hi });
    } else if (dg.mode === 'fadeIn') {
      setActivity(e, { fadeIn: Math.max(0, Math.min(dg.hi + 1 - dg.lo, dg.fadeIn + df)) });
    } else {
      setActivity(e, { fadeOut: Math.max(0, Math.min(dg.hi + 1 - dg.lo, dg.fadeOut - df)) });
    }
  };
  const onUp = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const dg = dragRef.current;
    if (!dg || dg.pointerId !== ev.pointerId) return;
    dragRef.current = null;
    if (dg.moved) docStore.endGesture();
  };

  const scene = currentScene();
  const sel = new Set(selection);
  return (
    <>
      <div className="pdf-fx-group" onClick={toggleOpen} title="Forces, fluids and feedback trails: where each one is active">
        <span>{open ? '▾' : '▸'}</span> Effects <span className="pd-muted">({entries.length})</span>
      </div>
      <div className="pdf-fx-groupbar" onClick={toggleOpen} />
      {open && (
        <>
          <div className="pdf-headers">
            {entries.map((e) => {
              const st = effectStatus(docStore.doc, scene, e);
              const on = enabledAt(docStore.doc, e, frame);
              return (
                <div key={e.id} className={`pdf-layer pdf-fx-row ${sel.has(e.id) ? 'pdf-active' : ''}`} onClick={() => select(e)} title={`${e.name} (${e.attached}): ${statusText(st)}`}>
                  <span className="pdf-tag" style={{ background: COLORS[e.kind] }} />
                  <button
                    className={`pdf-icon ${on ? 'pdf-on' : ''}`}
                    title={on ? 'Enabled at this frame (click: disable; keyed = sets a key)' : 'Disabled at this frame (click: enable)'}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      toggleEffectEnabled(e, useEditor.getState().frame);
                    }}
                  >
                    {on ? '◉' : '○'}
                  </button>
                  <span className="pdf-name">{e.name} <span className="pd-muted">· {e.attached}</span></span>
                  <span className={`pdf-fx-status pdf-fx-${st.state}`}>{st.state === 'fading' ? `${Math.round(st.factor * 100)}%` : st.state}</span>
                </div>
              );
            })}
            {!entries.length ? <div className="pdf-layer pd-muted">No forces, fluids or trails</div> : null}
          </div>
          <div className="pdf-cells-wrap">
            <canvas ref={canvasRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
          </div>
        </>
      )}
    </>
  );
}

/** Draw the lanes (exported for reuse; pure canvas drawing from the document). */
export function drawLanes(g: CanvasRenderingContext2D, list: EffectEntry[], w: number, H: number, a: TimeAxis, current: number, selected: Set<string>): void {
  const d = docStore.doc;
  const frames = d.settings.frames;
  g.fillStyle = '#1d1f23';
  g.fillRect(0, 0, w, H);
  const xEnd = frameToX(a, frames);
  if (xEnd < w) {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(xEnd, 0, w - xEnd, H);
  }
  const f0 = Math.max(0, Math.floor(a.scrollX)), f1 = Math.min(frames - 1, Math.ceil(a.scrollX + w / a.pxPerFrame));
  list.forEach((e, ri) => {
    const y = ri * ROW_H;
    const top = y + 4, bh = ROW_H - 9;
    const color = COLORS[e.kind];
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillRect(0, y + ROW_H - 1, w, 1);
    if (selected.has(e.id)) {
      g.fillStyle = 'rgba(74,158,255,0.08)';
      g.fillRect(0, y, w, ROW_H - 1);
    }
    const gm = geometry(e, a);
    // activity profile: one column per frame, height = factor (fades are slopes)
    g.beginPath();
    g.moveTo(frameToX(a, f0), top + bh);
    for (let f = f0; f <= f1; f++) {
      const k = effectFactor(d, e, f);
      g.lineTo(frameToX(a, f), top + bh * (1 - k));
      g.lineTo(frameToX(a, f + 1), top + bh * (1 - k));
    }
    g.lineTo(frameToX(a, f1 + 1), top + bh);
    g.closePath();
    g.globalAlpha = 0.55;
    g.fillStyle = color;
    g.fill();
    g.globalAlpha = 1;
    // fade ramps drawn as straight slopes over the steps
    g.strokeStyle = color;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(gm.x0, top + bh);
    g.lineTo(gm.xin, top);
    g.lineTo(gm.xout, top);
    g.lineTo(gm.x1, top + bh);
    g.stroke();
    g.lineWidth = 1;
    // disabled inside the range: hatched
    g.save();
    g.beginPath();
    for (let f = Math.max(f0, gm.lo); f <= Math.min(f1, gm.hi); f++) if (!enabledAt(d, e, f)) g.rect(frameToX(a, f), top, a.pxPerFrame, bh);
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    for (let hx = gm.x0 - ROW_H; hx < gm.x1; hx += 6) {
      g.beginPath();
      g.moveTo(hx, y + ROW_H);
      g.lineTo(hx + ROW_H, y);
      g.stroke();
    }
    g.restore();
    // range outline, trim ends, fade handles
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.strokeRect(gm.x0 + 0.5, top + 0.5, Math.max(1, gm.x1 - gm.x0 - 1), bh - 1);
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillRect(gm.x0, top, 2, bh);
    g.fillRect(gm.x1 - 2, top, 2, bh);
    for (const hx of [gm.xin, gm.xout]) {
      g.beginPath();
      g.moveTo(hx - 4, top - 3);
      g.lineTo(hx + 4, top - 3);
      g.lineTo(hx, top + 3);
      g.closePath();
      g.fill();
    }
    // enabled keys
    g.fillStyle = '#ffd060';
    for (const t of enabledKeys(d, e)) {
      const kx = frameToX(a, t) + a.pxPerFrame / 2;
      g.beginPath();
      g.moveTo(kx, y + ROW_H / 2 - 4);
      g.lineTo(kx + 4, y + ROW_H / 2);
      g.lineTo(kx, y + ROW_H / 2 + 4);
      g.lineTo(kx - 4, y + ROW_H / 2);
      g.closePath();
      g.fill();
    }
  });
  drawPlayhead(g, a, current, H, 'rgba(255,90,79,0.9)');
}
