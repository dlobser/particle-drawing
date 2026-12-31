/**
 * Painting of comp layer rows in the Frames tab: one bar per clip with the comp's name, marks for speed /
 * reverse / loop / freeze / remap / rendered (lanes.ts clipMarks), loop boundaries as ticks, the frames where
 * the clip shows nothing (outside its comp with loop "Nothing") hatched, and the drop preview of a comp
 * dragged from the Comps panel. Geometry and hit-testing: lanes.ts.
 */
import { clipEnd, clipLinearTime, compFrames, findComp, layerClips, type CompLayer, type Id, type PDDocument } from '../../core';
import type { TimeAxis } from '../frames/ruler';
import { clipBar, clipMarks } from './lanes';

export interface ClipRowPaint {
  g: CanvasRenderingContext2D;
  doc: PDDocument;
  layer: CompLayer;
  y: number;
  h: number;
  w: number;
  axis: TimeAxis;
  color: string;
  selected: ReadonlySet<Id>;
  dim: boolean;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

export function paintClipRow(p: ClipRowPaint): void {
  const { g, doc, layer, y, h, w, axis: a, color, selected } = p;
  const base = p.dim ? 0.35 : 1;
  for (const clip of layerClips(layer)) {
    const { x0, x1 } = clipBar(clip, a);
    if (x1 < 0 || x0 > w) continue;
    const sel = selected.has(clip.id);
    const top = y + 3, bh = h - 7;
    const bw = Math.max(2, x1 - x0 - 1);
    g.save();
    roundRect(g, x0 + 0.5, top, bw, bh, 3);
    g.globalAlpha = base * (clip.visible === false ? 0.3 : sel ? 0.85 : 0.6);
    g.fillStyle = color;
    g.fill();
    g.clip();
    // frames where the clip shows nothing (inner time outside its comp, loop "Nothing") and loop ticks
    const frames = compFrames(doc, clip.comp);
    if (clip.freeze !== true && clip.remap !== true && a.pxPerFrame >= 2) {
      const f0 = Math.max(clip.start, Math.floor(a.scrollX)), f1 = Math.min(clipEnd(clip) - 1, Math.ceil(a.scrollX + w / a.pxPerFrame));
      let prevLap: number | null = null;
      for (let f = f0; f <= f1; f++) {
        const inner = clipLinearTime(clip, f);
        const x = (f - a.scrollX) * a.pxPerFrame;
        if ((clip.loop ?? 'none') === 'none' && (inner < 0 || inner >= frames)) {
          g.globalAlpha = base * 0.55;
          g.fillStyle = '#16181c';
          g.fillRect(x, top, a.pxPerFrame, bh);
        }
        const lap = Math.floor(inner / Math.max(1, frames));
        if (prevLap !== null && lap !== prevLap && clip.loop !== 'none' && clip.loop !== 'hold') {
          g.globalAlpha = base * 0.9;
          g.fillStyle = '#ffffff';
          g.fillRect(Math.round(x) - 0.5, top, 1, bh);
        }
        prevLap = lap;
      }
    }
    // label: comp name, then marks
    g.globalAlpha = base;
    g.fillStyle = '#101114';
    g.font = '10px system-ui, sans-serif';
    g.textBaseline = 'middle';
    const name = clip.name || findComp(doc, clip.comp)?.name || 'comp';
    const marks = clipMarks(clip);
    const text = marks.length ? `${name}  ·  ${marks.join(' · ')}` : name;
    if (bw > 14) g.fillText(text, Math.max(x0, 0) + 5, y + h / 2 - 1);
    g.restore();
    // edges (trim handles) and selection outline
    g.globalAlpha = base;
    g.fillStyle = 'rgba(255,255,255,0.55)';
    if (bw > 6) {
      g.fillRect(x0 + 1.5, top + 3, 1, bh - 6);
      g.fillRect(x1 - 2.5, top + 3, 1, bh - 6);
    }
    if (sel) {
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.5;
      roundRect(g, x0 + 0.5, top, bw, bh, 3);
      g.stroke();
      g.lineWidth = 1;
    }
    g.globalAlpha = 1;
  }
}

/** Dashed outline where a dragged comp would land (row top y, start frame, length). */
export function paintDropPreview(g: CanvasRenderingContext2D, a: TimeAxis, y: number, h: number, start: number, length: number, ok: boolean, newLayer: boolean): void {
  const x0 = (start - a.scrollX) * a.pxPerFrame, x1 = (start + length - a.scrollX) * a.pxPerFrame;
  g.save();
  g.setLineDash([4, 3]);
  g.strokeStyle = ok ? '#ffd060' : '#ff6a5f';
  g.lineWidth = 1.5;
  if (newLayer) {
    // a new layer goes in at this boundary: a line across, and the clip span on it
    g.beginPath();
    g.moveTo(0, y + 0.5);
    g.lineTo(x1 + 40, y + 0.5);
    g.stroke();
    g.strokeRect(x0 + 0.5, y - 8, Math.max(2, x1 - x0 - 1), 16);
  } else g.strokeRect(x0 + 0.5, y + 3, Math.max(2, x1 - x0 - 1), h - 7);
  g.restore();
}
