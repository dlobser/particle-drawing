/** Gather what the Animate On planner needs to know about strokes (length, position, order, raw timing). */
import { findStrokeHome, RAW_LAYOUT, type Id, type PDDocument, type Stroke } from '../../core';
import { buildArcLengthTable } from '../../curves/arcLength';
import { evaluateScene } from '../../engine/evaluate';
import type { StrokeFacts } from './plan';

function strokeLength(s: Stroke): number {
  try {
    return buildArcLengthTable(s.curve as never).total;
  } catch {
    return 0;
  }
}

function rawTiming(s: Stroke): StrokeFacts['raw'] {
  const raw = s.raw;
  if (!raw || raw.count < 2) return undefined;
  const fields = (raw.layout || RAW_LAYOUT).split(/\s+/);
  const stride = fields.length;
  const ix = fields.indexOf('x'), iy = fields.indexOf('y'), iz = fields.indexOf('z'), it = fields.indexOf('t');
  if (it < 0) return undefined;
  const u: number[] = [0], ms: number[] = [raw.data[it]];
  let acc = 0;
  for (let i = 1; i < raw.count; i++) {
    const a = (i - 1) * stride, b = i * stride;
    acc += Math.hypot(raw.data[b + ix] - raw.data[a + ix], raw.data[b + iy] - raw.data[a + iy], iz >= 0 ? raw.data[b + iz] - raw.data[a + iz] : 0);
    u.push(acc);
    ms.push(raw.data[b + it]);
  }
  if (acc <= 0) return undefined;
  return { u: u.map((x) => x / acc), ms };
}

export function gatherFacts(doc: PDDocument, ids: Id[], frame: number): StrokeFacts[] {
  const scene = evaluateScene(doc, frame);
  const camPos = scene.camera ? [scene.camera.world[12], scene.camera.world[13], scene.camera.world[14]] : [0, 0, 2000];
  const outliner: Id[] = [];
  for (const l of doc.layers) for (const d of l.drawings) outliner.push(...d.strokes);
  const out: StrokeFacts[] = [];
  for (const id of ids) {
    const s = doc.strokes.find((x) => x.id === id);
    if (!s) continue;
    const pts = s.curve.points;
    let cx = 0, cy = 0, cz = 0, n = 0;
    for (let i = 0; i + 2 < pts.length; i += 9) {
      cx += pts[i]; cy += pts[i + 1]; cz += pts[i + 2]; n++;
    }
    if (n) { cx /= n; cy /= n; cz /= n; }
    const m = scene.worldMatrices.get(s.surface);
    const w = m
      ? [m[0] * cx + m[4] * cy + m[8] * cz + m[12], m[1] * cx + m[5] * cy + m[9] * cz + m[13], m[2] * cx + m[6] * cy + m[10] * cz + m[14]]
      : [cx, cy, cz];
    out.push({
      id,
      length: strokeLength(s),
      center: [w[0], w[1], w[2]],
      drawnIndex: doc.strokes.indexOf(s),
      outlinerIndex: outliner.indexOf(id),
      depth: Math.hypot(w[0] - camPos[0], w[1] - camPos[1], w[2] - camPos[2]),
      drawingStart: findStrokeHome(doc, id)?.drawing.start ?? 0,
      raw: rawTiming(s),
    });
  }
  return out;
}
