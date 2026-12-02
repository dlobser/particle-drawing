/**
 * Tween in the Frames tab: a connecting bar between key cells (ticks on computed frames, dashed when a
 * segment is off), a key-type glyph on every key cell (left half = in side, right half = out side), a
 * "Tween" toggle in the layer header, and a small key-type popover when a key cell is clicked.
 */
import { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Layer } from '../../core';
import { readTween, tweenEnabled, tweenKeys, keySides } from '../../core/tween';
import type { TweenKeyType } from '../../curves/tweenTiming';
import { cellDownHandlers, layerHeaderExtras, rowPainters } from '../frames/extensions';
import { frameToX } from '../frames/ruler';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { setKeyTypeOp, toggleTweenOp } from './ops';

export const TWEEN_COLOR = '#ffc857';

export const KEY_GLYPH: Record<TweenKeyType, string> = { smooth: '●', linear: '◆', flat: '■', hold: '▮', custom: '★' };
export const KEY_LABEL: Record<TweenKeyType, string> = {
  smooth: 'Smooth: eases through the key (top of a bounce)',
  linear: 'Linear: sharp corner, full speed at the key (ball hits the ground)',
  flat: 'Flat: comes to a full stop at the key',
  hold: 'Hold: keeps this pose until the next key',
  custom: 'Custom: in / out speed set in the Tween panel',
};

function glyph(g: CanvasRenderingContext2D, type: TweenKeyType, cx: number, cy: number, r: number, half: 'left' | 'right' | 'both') {
  g.save();
  g.beginPath();
  if (half === 'left') g.rect(cx - r - 1, cy - r - 1, r + 1, 2 * r + 2);
  else if (half === 'right') g.rect(cx, cy - r - 1, r + 1, 2 * r + 2);
  else g.rect(cx - r - 1, cy - r - 1, 2 * r + 2, 2 * r + 2);
  g.clip();
  g.beginPath();
  switch (type) {
    case 'smooth':
      g.arc(cx, cy, r, 0, Math.PI * 2);
      break;
    case 'linear':
      g.moveTo(cx, cy - r);
      g.lineTo(cx + r, cy);
      g.lineTo(cx, cy + r);
      g.lineTo(cx - r, cy);
      g.closePath();
      break;
    case 'flat':
      g.rect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
      break;
    case 'hold':
      g.rect(cx - r, cy - r * 0.45, r * 2, r * 0.9);
      break;
    default:
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const rr = k % 2 ? r * 0.45 : r;
        if (k) g.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
        else g.moveTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
      }
      g.closePath();
  }
  g.fill();
  g.stroke();
  g.restore();
}

rowPainters.push(({ g, layer, y, h, w, axis }) => {
  const t = readTween(layer);
  if (!t || !tweenEnabled(layer)) return;
  const keys = tweenKeys(layer);
  const mid = y + h / 2;
  const step = Math.max(1, Math.round(t.step ?? 1));
  g.save();
  for (let i = 0; i < keys.length - 1; i++) {
    const k1 = keys[i], k2 = keys[i + 1];
    const keyW = Math.max(3, axis.pxPerFrame);
    const x0 = frameToX(axis, k1.start) + Math.min(keyW, frameToX(axis, k1.start + 1) - frameToX(axis, k1.start));
    const x1 = frameToX(axis, k2.start);
    if (x1 < 0 || x0 > w || x1 <= x0) continue;
    const off = t.segments?.[k1.id]?.off;
    g.strokeStyle = TWEEN_COLOR;
    g.globalAlpha = off ? 0.35 : 0.9;
    g.lineWidth = 2;
    g.setLineDash(off ? [3, 3] : []);
    g.beginPath();
    g.moveTo(x0 + 1, mid + 5.5);
    g.lineTo(x1 - 1, mid + 5.5);
    g.stroke();
    g.setLineDash([]);
    if (!off && axis.pxPerFrame >= 6) {
      g.fillStyle = TWEEN_COLOR;
      for (let f = k1.start + step; f < k2.start; f += step) g.fillRect(frameToX(axis, f) + axis.pxPerFrame / 2 - 1.5, mid + 3, 3, 5);
    }
    if (t.segments?.[k1.id]?.arc && x1 - x0 > 14) {
      g.fillStyle = TWEEN_COLOR;
      g.font = '9px system-ui, sans-serif';
      g.fillText('⌒', (x0 + x1) / 2 - 3, mid - 3);
    }
  }
  // key type glyphs on key cells
  g.globalAlpha = 1;
  g.lineWidth = 1;
  g.strokeStyle = '#111';
  g.fillStyle = TWEEN_COLOR;
  const r = Math.min(4.5, Math.max(3, axis.pxPerFrame / 3));
  for (const k of keys) {
    const cx = frameToX(axis, k.start) + Math.max(3, Math.min(axis.pxPerFrame, 40)) / 2;
    if (cx < -10 || cx > w + 10) continue;
    const sides = keySides(t, k.id);
    const cy = y + h - r - 2;
    if (sides.in.type === sides.out.type) glyph(g, sides.in.type, cx, cy, r, 'both');
    else {
      glyph(g, sides.in.type, cx, cy, r, 'left');
      glyph(g, sides.out.type, cx, cy, r, 'right');
    }
  }
  g.restore();
});

// ------------------------------------------------------------------ key popover

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function KeyPopover({ layerId, drawingId, x, y, onClose }: { layerId: string; drawingId: string; x: number; y: number; onClose(): void }) {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  const [startFrame] = useState(frame);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest?.('.pd-tween-pop')) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const t = setTimeout(() => window.addEventListener('pointerdown', down, true));
    window.addEventListener('keydown', key);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  useEffect(() => {
    if (frame !== startFrame) onClose();
  }, [frame, startFrame, onClose]);
  const layer = docStore.doc.layers.find((l) => l.id === layerId);
  const d = layer?.drawings.find((x) => x.id === drawingId);
  if (!layer || !d) return null;
  const sides = keySides(readTween(layer), drawingId);
  const types: TweenKeyType[] = ['smooth', 'linear', 'flat', 'hold'];
  const row = (side: 'both' | 'in' | 'out', cur: TweenKeyType | null) => (
    <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
      <span className="pd-muted" style={{ width: 34, fontSize: 10 }}>{side === 'both' ? 'Key' : side === 'in' ? 'In' : 'Out'}</span>
      {types.map((ty) => (
        <button
          key={ty}
          className="pd-btn pd-small"
          title={KEY_LABEL[ty]}
          style={{ minWidth: 30, minHeight: 28, borderColor: cur === ty ? TWEEN_COLOR : undefined, color: cur === ty ? TWEEN_COLOR : undefined }}
          onClick={() => setKeyTypeOp(layerId, drawingId, ty, side)}
        >
          {KEY_GLYPH[ty]}
        </button>
      ))}
    </div>
  );
  return (
    <div
      className="pd-tween-pop"
      style={{ position: 'fixed', left: Math.min(x, window.innerWidth - 230), top: Math.max(4, y - 118), zIndex: 1000, width: 220, padding: 8, background: 'var(--pd-panel-2, #2a2b30)', border: '1px solid var(--pd-border, #444)', borderRadius: 6, boxShadow: '0 8px 24px rgba(0,0,0,0.45)', fontSize: 11 }}
    >
      <div style={{ marginBottom: 4 }}>
        Key at frame {d.start} <span className="pd-muted">· {sides.in.type === sides.out.type ? sides.in.type : `${sides.in.type} / ${sides.out.type}`}</span>
      </div>
      {row('both', sides.in.type === sides.out.type ? sides.in.type : null)}
      {row('in', sides.in.type)}
      {row('out', sides.out.type)}
      <div className="pd-muted" style={{ marginTop: 4, fontSize: 10 }}>Alt+K cycles. Custom speeds: Tween panel.</div>
    </div>
  );
}

export function closeKeyPopover() {
  const r = root, h = host;
  root = null;
  host = null;
  if (r) setTimeout(() => {
    r.unmount();
    h?.remove();
  });
}

export function openKeyPopover(layerId: string, drawingId: string, x: number, y: number) {
  closeKeyPopover();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(<KeyPopover layerId={layerId} drawingId={drawingId} x={x} y={y} onClose={closeKeyPopover} />);
}

cellDownHandlers.push(({ layer, frame, event }) => {
  if (!tweenEnabled(layer) || event.shiftKey) return false;
  const k = tweenKeys(layer).find((d) => d.start === frame);
  if (k) {
    const e = event as PointerEvent;
    setTimeout(() => openKeyPopover(layer.id, k.id, e.clientX + 8, e.clientY));
  }
  return false; // selection / move still happen
});

// ------------------------------------------------------------------ header toggle

function TweenToggle({ layer }: { layer: Layer }) {
  if (layer.persistent) return null;
  const on = tweenEnabled(layer);
  return (
    <button
      className={`pdf-icon ${on ? 'pdf-on' : ''}`}
      style={on ? { color: TWEEN_COLOR } : undefined}
      title={on ? 'Tween on: frames between drawings are inbetweened (click to turn off, Alt+T)' : 'Tween: inbetween the frames between this layer\'s drawings (Alt+T)'}
      onClick={(e) => {
        e.stopPropagation();
        useEditor.setState({ activeLayerId: layer.id });
        toggleTweenOp();
      }}
    >
      ⋯
    </button>
  );
}
layerHeaderExtras.push(TweenToggle);
