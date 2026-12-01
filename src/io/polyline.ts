/**
 * Baked polylines for custom pipelines (spec "format" conversions: CSV / plain JSON).
 * Each stroke visible at a frame is baked (arc-length samples) and written with every channel,
 * positions both surface-local and world.
 */
import { mat4, vec3 } from 'gl-matrix';
import type { PDDocument } from '../core/types';
import { bakeStroke } from '../engine/bake/bakeStroke';
import {
  S_ARC, S_COLOR, S_DENSITY, S_DOTSIZE, S_JITTER, S_MIX, S_NORMAL, S_OPACITY, S_POS, S_SCATTER, S_SIDE, S_TAN, S_WIDTH, SAMPLE_FLOATS,
} from '../engine/bake/layout';
import { evaluateScene } from '../engine/evaluate';

/** Column names per sample, in CSV order (after frame, stroke, layer, index). */
export const POLYLINE_COLUMNS = [
  'u', 's', 'x', 'y', 'z', 'wx', 'wy', 'wz', 'width', 'opacity', 'r', 'g', 'b', 'a',
  'tx', 'ty', 'tz', 'sx', 'sy', 'sz', 'nx', 'ny', 'nz', 'scatter', 'profileMix', 'dotSize', 'density', 'jitter',
] as const;

export interface PolylineStroke {
  id: string;
  layer: string;
  look: string;
  closed: boolean;
  /** Rows of POLYLINE_COLUMNS. */
  samples: number[][];
}

export interface PolylineFrame {
  frame: number;
  strokes: PolylineStroke[];
}

export function bakedPolylines(doc: PDDocument, frames: number[]): PolylineFrame[] {
  const out: PolylineFrame[] = [];
  const cache = new Map<string, ReturnType<typeof bakeStroke>>();
  for (const frame of frames) {
    const scene = evaluateScene(doc, frame);
    const strokes: PolylineStroke[] = [];
    for (const es of scene.strokes) {
      const key = es.animated ? `${es.stroke.id}@${frame}` : es.stroke.id;
      let b = cache.get(key);
      if (!b) cache.set(key, (b = bakeStroke(es.stroke)));
      const rows: number[][] = [];
      const w = vec3.create();
      for (let i = 0; i < b.count; i++) {
        const o = i * SAMPLE_FLOATS;
        const d = b.data;
        vec3.transformMat4(w, [d[o + S_POS], d[o + S_POS + 1], d[o + S_POS + 2]], es.model as mat4);
        rows.push([
          b.count > 1 ? i / (b.count - 1) : 0, d[o + S_ARC], d[o + S_POS], d[o + S_POS + 1], d[o + S_POS + 2], w[0], w[1], w[2],
          d[o + S_WIDTH], d[o + S_OPACITY], d[o + S_COLOR], d[o + S_COLOR + 1], d[o + S_COLOR + 2], d[o + S_COLOR + 3],
          d[o + S_TAN], d[o + S_TAN + 1], d[o + S_TAN + 2], d[o + S_SIDE], d[o + S_SIDE + 1], d[o + S_SIDE + 2],
          d[o + S_NORMAL], d[o + S_NORMAL + 1], d[o + S_NORMAL + 2], d[o + S_SCATTER], d[o + S_MIX], d[o + S_DOTSIZE], d[o + S_DENSITY], d[o + S_JITTER],
        ].map((v) => Math.round(v * 1e5) / 1e5));
      }
      strokes.push({ id: es.stroke.id, layer: es.layer.id, look: es.stroke.look, closed: es.stroke.curve.closed, samples: rows });
    }
    out.push({ frame, strokes });
  }
  return out;
}

export function polylinesToJson(doc: PDDocument, frames: PolylineFrame[]): string {
  return JSON.stringify({
    format: 'particle-drawing-polylines',
    version: '1.0',
    fps: doc.settings.fps,
    width: doc.settings.width,
    height: doc.settings.height,
    columns: POLYLINE_COLUMNS,
    layers: doc.layers.map((l) => ({ id: l.id, name: l.name })),
    frames,
  });
}

export function polylinesToCsv(frames: PolylineFrame[]): string {
  const lines = [['frame', 'stroke', 'layer', 'index', ...POLYLINE_COLUMNS].join(',')];
  for (const f of frames) {
    for (const s of f.strokes) s.samples.forEach((row, i) => lines.push([f.frame, s.id, s.layer, i, ...row].join(',')));
  }
  return lines.join('\n') + '\n';
}

/** Frames to export: just `frame`, or every frame of the project when `allFrames`. */
export function exportFrames(doc: PDDocument, allFrames: boolean, frame = 0): number[] {
  if (!allFrames) return [frame];
  return Array.from({ length: Math.max(1, doc.settings.frames) }, (_, i) => i);
}
