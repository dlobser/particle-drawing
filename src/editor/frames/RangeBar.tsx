/**
 * Timeline range bar (under every Timeline tab): the track is the whole project, the thumb is the
 * visible range of the shared time view (frames/timeView.ts). Drag the thumb's middle to pan, drag its
 * left / right end handle to zoom (that end moves, the other stays), double-click the thumb (or Fit)
 * to see the whole project, click the track to jump there. The playhead, in/out marks and markers show
 * as faint ticks. Handles are 14 px wide so they work with a pen.
 */
import { useRef } from 'react';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { useFrames } from './framesState';
import { fitTime, setTimeRange, setTimeView } from './timeView';
import { markers } from './ops';

const HANDLE = 14;
const MIN_THUMB = HANDLE * 2 + 8;

type Drag = { mode: 'pan' | 'left' | 'right'; x0: number; from: number; to: number; scroll: number; pointerId: number };

export function RangeBar() {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  const scrollX = useFrames((s) => s.scrollX);
  const ppf = useFrames((s) => s.pxPerFrame);
  const viewW = useFrames((s) => s.viewW);
  const viewLeft = useFrames((s) => s.viewLeft);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const s = docStore.doc.settings;
  const F = Math.max(1, s.frames);
  const trackW = Math.max(1, viewW);
  const from = scrollX;
  const to = scrollX + (viewW > 0 ? viewW / ppf : F);
  const toPx = (f: number) => (Math.max(0, Math.min(F, f)) / F) * trackW;
  let x0 = toPx(from), x1 = toPx(to);
  if (x1 - x0 < MIN_THUMB) {
    const c = (x0 + x1) / 2;
    x0 = Math.max(0, Math.min(trackW - MIN_THUMB, c - MIN_THUMB / 2));
    x1 = x0 + MIN_THUMB;
  }
  const whole = from <= 0.001 && to >= F - 0.001;
  const rIn = typeof s.rangeIn === 'number' ? s.rangeIn : undefined;
  const rOut = typeof s.rangeOut === 'number' ? s.rangeOut + 1 : undefined;

  const start = (mode: Drag['mode']) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    drag.current = { mode, x0: e.clientX, from, to: Math.min(F, to), scroll: scrollX, pointerId: e.pointerId };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const df = ((e.clientX - d.x0) / trackW) * F;
    if (d.mode === 'pan') setTimeView({ scrollX: d.scroll + df });
    else if (d.mode === 'left') setTimeRange(Math.max(0, Math.min(d.to - 1, d.from + df)), d.to, 'to');
    else setTimeRange(d.from, Math.min(F, Math.max(d.from + 1, d.to + df)), 'from');
  };
  const end = (e: React.PointerEvent) => {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  };
  // click on the track outside the thumb: centre the view there, then keep dragging as a pan
  const onTrackDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !trackRef.current) return;
    const r = trackRef.current.getBoundingClientRect();
    const f = ((e.clientX - r.left) / trackW) * F;
    const span = to - from;
    setTimeView({ scrollX: f - span / 2 });
    const sx = useFrames.getState().scrollX;
    try {
      trackRef.current.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    drag.current = { mode: 'pan', x0: e.clientX, from: sx, to: sx + span, scroll: sx, pointerId: e.pointerId };
  };

  const tick = (f: number, cls: string, title?: string) => <span key={`${cls}${f}`} className={`pdr-tick ${cls}`} style={{ left: toPx(f) }} title={title} />;
  const visibleFrames = Math.round(Math.min(F, to) - Math.max(0, from));

  return (
    <div className="pdr">
      <div className="pdr-gutter" style={{ width: Math.max(0, viewLeft) }}>
        <button className="pdf-btn pdr-fit" title="Show the whole project (double-click the bar does the same)" disabled={whole} onClick={fitTime}>
          Fit
        </button>
        <span className="pdr-info" title="Visible frames (wheel over the timeline zooms at the cursor, Shift+wheel pans)">
          {Math.max(0, Math.floor(from))}–{Math.min(F, Math.ceil(to))} · {visibleFrames}f
        </span>
      </div>
      <div
        className="pdr-track"
        ref={trackRef}
        style={{ width: trackW }}
        onPointerDown={onTrackDown}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        title="Visible range: drag the middle to pan, drag an end to zoom, double-click to fit"
      >
        {rIn !== undefined ? tick(rIn, 'pdr-in', 'In mark') : null}
        {rOut !== undefined ? tick(rOut, 'pdr-out', 'Out mark') : null}
        {markers(docStore.doc).map((m) => tick(m.frame, 'pdr-marker', m.label))}
        {tick(frame + 0.5, 'pdr-playhead', 'Playhead')}
        <div
          className={`pdr-thumb ${whole ? 'pdr-whole' : ''}`}
          style={{ left: x0, width: x1 - x0 }}
          onPointerDown={start('pan')}
          onDoubleClick={(e) => {
            e.stopPropagation();
            fitTime();
          }}
        >
          <span className="pdr-handle pdr-left" style={{ width: HANDLE }} onPointerDown={start('left')} title="Drag: move the start of the visible range (zoom)" />
          <span className="pdr-handle pdr-right" style={{ width: HANDLE }} onPointerDown={start('right')} title="Drag: move the end of the visible range (zoom)" />
        </div>
      </div>
    </div>
  );
}
