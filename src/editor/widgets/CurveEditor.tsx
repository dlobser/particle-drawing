/**
 * Reusable curve editor (spec: "Every curve field opens the same curve editor widget, with the same
 * presets and copy/paste"). Edits a Curve1D: keys [x, y, inSlope?, outSlope?].
 *
 *   <CurveEditor value={curve} onChange={(c, phase) => ...} presets={PROFILE_PRESETS} fill />
 *
 * Drag a point to move it. Double-click empty space to add a point, double-click (or Alt-click /
 * right-click) a point to delete it. "Auto" clears tangents so slopes are computed smoothly.
 * Phases: start / change / end around a drag, commit for single edits (one undo step each).
 */
import { useEffect, useRef, useState } from 'react';
import { bakeLUT, type Curve1D, type CurveKey } from '../../curves/curve1d';
import { cloneCurve } from '../../curves/presets';
import type { EditPhase } from './NumberField';

export interface CurveEditorProps {
  value: Curve1D;
  onChange(next: Curve1D, phase: EditPhase): void;
  presets?: Record<string, Curve1D>;
  xRange?: [number, number];
  yRange?: [number, number];
  height?: number;
  /** Shade the area under the curve (density profiles). */
  fill?: boolean;
  /** Vertical marker at this x (e.g. live pen pressure). */
  marker?: number | null;
  label?: string;
}

let clipboard: Curve1D | null = null;
const HIT = 10;
const PAD = 8;

export function CurveEditor(p: CurveEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(240);
  const dragRef = useRef<{ index: number; curve: Curve1D } | null>(null);
  const [hover, setHover] = useState(-1);
  const height = p.height ?? 110;
  const [x0, x1] = p.xRange ?? [0, 1];
  const [y0, y1] = p.yRange ?? [0, 1];

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(80, Math.floor(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toPx = (x: number, y: number): [number, number] => [
    PAD + ((x - x0) / (x1 - x0)) * (width - 2 * PAD),
    PAD + (1 - (y - y0) / (y1 - y0)) * (height - 2 * PAD),
  ];
  const fromPx = (px: number, py: number): [number, number] => [
    x0 + ((px - PAD) / (width - 2 * PAD)) * (x1 - x0),
    y0 + (1 - (py - PAD) / (height - 2 * PAD)) * (y1 - y0),
  ];

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = height * dpr;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(c);
    const fg = css.getPropertyValue('--pd-curve').trim() || '#9cf';
    const grid = css.getPropertyValue('--pd-grid').trim() || 'rgba(255,255,255,0.08)';
    g.clearRect(0, 0, width, height);
    g.strokeStyle = grid;
    g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const [gx] = toPx(x0 + ((x1 - x0) * i) / 4, 0);
      const [, gy] = toPx(0, y0 + ((y1 - y0) * i) / 4);
      g.beginPath();
      g.moveTo(gx, PAD);
      g.lineTo(gx, height - PAD);
      g.moveTo(PAD, gy);
      g.lineTo(width - PAD, gy);
      g.stroke();
    }
    const lut = bakeLUT(p.value, 128, x0, x1);
    g.beginPath();
    for (let i = 0; i < lut.length; i++) {
      const [px, py] = toPx(x0 + ((x1 - x0) * i) / (lut.length - 1), lut[i]);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    if (p.fill) {
      const [ex, ey] = toPx(x1, y0);
      const [sx] = toPx(x0, y0);
      g.save();
      g.lineTo(ex, ey);
      g.lineTo(sx, ey);
      g.closePath();
      g.fillStyle = fg;
      g.globalAlpha = 0.18;
      g.fill();
      g.restore();
      g.beginPath();
      for (let i = 0; i < lut.length; i++) {
        const [px, py] = toPx(x0 + ((x1 - x0) * i) / (lut.length - 1), lut[i]);
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
    }
    g.strokeStyle = fg;
    g.lineWidth = 2;
    g.stroke();
    if (p.marker !== undefined && p.marker !== null) {
      const [mx] = toPx(p.marker, 0);
      g.strokeStyle = '#f90';
      g.beginPath();
      g.moveTo(mx, PAD);
      g.lineTo(mx, height - PAD);
      g.stroke();
    }
    p.value.keys.forEach((k, i) => {
      const [px, py] = toPx(k[0], k[1]);
      g.beginPath();
      g.arc(px, py, i === hover ? 6 : 4.5, 0, Math.PI * 2);
      g.fillStyle = i === hover ? '#fff' : fg;
      g.fill();
    });
  });

  const keyAt = (px: number, py: number) =>
    p.value.keys.findIndex((k) => {
      const [kx, ky] = toPx(k[0], k[1]);
      return Math.hypot(kx - px, ky - py) <= HIT;
    });

  const local = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const clampY = (y: number) => Math.min(y1, Math.max(y0, y));

  const removeKey = (i: number) => {
    if (p.value.keys.length <= 2) return;
    const keys = p.value.keys.filter((_, j) => j !== i);
    p.onChange({ ...p.value, keys }, 'commit');
  };

  return (
    <div className="pd-curve" ref={wrapRef}>
      <div className="pd-curve-bar">
        {p.label ? <span className="pd-curve-label">{p.label}</span> : null}
        {p.presets ? (
          <select
            className="pd-select pd-small"
            value=""
            onChange={(e) => {
              const c = p.presets?.[e.target.value];
              if (c) p.onChange(cloneCurve(c), 'commit');
            }}
          >
            <option value="">Preset…</option>
            {Object.keys(p.presets).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        ) : null}
        <button className="pd-btn pd-small" title="Copy curve" onClick={() => (clipboard = cloneCurve(p.value))}>
          Copy
        </button>
        <button className="pd-btn pd-small" title="Paste curve" onClick={() => clipboard && p.onChange(cloneCurve(clipboard), 'commit')}>
          Paste
        </button>
        <button
          className="pd-btn pd-small"
          title="Smooth automatic tangents"
          onClick={() => p.onChange({ ...p.value, keys: p.value.keys.map((k) => [k[0], k[1]] as CurveKey) }, 'commit')}
        >
          Auto
        </button>
      </div>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height, display: 'block', touchAction: 'none' }}
        onContextMenu={(e) => {
          e.preventDefault();
          const i = keyAt(...local(e));
          if (i >= 0) removeKey(i);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const [px, py] = local(e);
          const i = keyAt(px, py);
          if (i < 0) return;
          if (e.altKey) {
            removeKey(i);
            return;
          }
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          dragRef.current = { index: i, curve: cloneCurve(p.value) };
          p.onChange(p.value, 'start');
        }}
        onPointerMove={(e) => {
          const [px, py] = local(e);
          const d = dragRef.current;
          if (!d) {
            setHover(keyAt(px, py));
            return;
          }
          const [x, y] = fromPx(px, py);
          const keys = d.curve.keys.map((k) => [...k] as CurveKey);
          const n = keys.length;
          const k = keys[d.index];
          const lo = d.index > 0 ? keys[d.index - 1][0] + 1e-3 : x0;
          const hi = d.index < n - 1 ? keys[d.index + 1][0] - 1e-3 : x1;
          // end points keep their x so the curve always spans the range
          k[0] = d.index === 0 || d.index === n - 1 ? k[0] : Math.min(hi, Math.max(lo, x));
          k[1] = clampY(y);
          p.onChange({ ...d.curve, keys }, 'change');
        }}
        onPointerUp={() => {
          if (!dragRef.current) return;
          dragRef.current = null;
          p.onChange(p.value, 'end');
        }}
        onDoubleClick={(e) => {
          const [px, py] = local(e);
          const i = keyAt(px, py);
          if (i >= 0) {
            removeKey(i);
            return;
          }
          const [x, y] = fromPx(px, py);
          if (x <= x0 || x >= x1) return;
          const keys = [...p.value.keys.map((k) => [...k] as CurveKey), [x, clampY(y)] as CurveKey].sort((a, b) => a[0] - b[0]);
          p.onChange({ ...p.value, keys }, 'commit');
        }}
      />
    </div>
  );
}
