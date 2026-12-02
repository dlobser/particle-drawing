/**
 * Preset thumbnails: the standard test stroke (an S-curve with a pressure ramp, `testStroke`) drawn with the
 * preset's brush dynamics and Look, rendered offscreen by a second engine instance (its own canvas, never the
 * viewport's document) through the file-render path. Cached on the preset (`thumbnail.key` = content hash).
 */
import { buildChannelCurves, createBrush, createDocument, newId, type Brush, type PDDocument, type PenSample, type RGBA, type Stroke } from '../../core';
import { resampleByArcLength } from '../../curves/arcLength';
import type { BezierPath } from '../../curves/bezier';
import { createEngine, type Engine } from '../../engine/engine';
import { presetContentHash, type BrushPreset } from '../../io/brushlib/format';
import { planLook } from '../../io/brushlib/project';
import { bytesToDataUrl } from '../../io/package/pdraw';
import { renderPreviewPng } from '../../io/render/runner';

export const THUMB_W = 192;
export const THUMB_H = 80;
export const THUMB_INK: RGBA = [0.1, 0.1, 0.12, 1];
export const THUMB_PAPER: RGBA = [0.96, 0.95, 0.92, 1];

/** Thumbnail cache key: content hash + renderer version. */
export const thumbKey = (p: BrushPreset) => `t2:${presetContentHash(p)}`;

/** Full brush from preset data (defaults for fields an old preset lacks). */
export function presetBrush(p: BrushPreset, color?: RGBA): Brush {
  const b = { ...createBrush(), ...(p.data as Partial<Brush>), name: p.name } as Brush;
  b.color = [...(color ?? (p.include.color && p.color ? p.color : THUMB_INK))] as RGBA;
  return b;
}

/** The S-curve (frame-relative, centred), as a Bezier path in frame units of a `w` x `h` frame. */
export function sCurvePath(w: number, h: number): BezierPath {
  const x0 = -w * 0.4, x1 = w * 0.4, a = h * 0.22;
  // three anchors: left low, centre, right high; handles make the S
  const P = (x: number, y: number) => [x, y, 0];
  const pts = [
    ...P(x0, -a), ...P(x0 - w * 0.05, -a), ...P(x0 + w * 0.22, -a * 1.6),
    ...P(0, 0), ...P(-w * 0.18, a * 1.4), ...P(w * 0.18, -a * 1.4),
    ...P(x1, a), ...P(x1 - w * 0.22, a * 1.6), ...P(x1 + w * 0.05, a),
  ];
  return { closed: false, points: pts };
}

/** Pen samples along the S: pressure ramps 0.08 -> 1, constant moderate speed. */
export function testSamples(path: BezierPath, brush: Brush, count = 160): PenSample[] {
  const res = resampleByArcLength(path, count);
  const n = res.positions.length / 3;
  const len = res.length || 1;
  const speed = brush.speedMax * 0.35;
  const out: PenSample[] = [];
  for (let i = 0; i < n; i++) {
    const u = n > 1 ? i / (n - 1) : 0;
    out.push({
      x: res.positions[i * 3], y: res.positions[i * 3 + 1], z: 0,
      pressure: 0.08 + 0.92 * u, tiltX: 0, tiltY: 0, twist: 0,
      t: ((u * len) / Math.max(1e-6, speed)) * 1000,
    });
  }
  return out;
}

/** A one-stroke document showing the preset's mark. Frame size follows the brush width so the stroke reads the same at any width. */
export function thumbDocument(p: BrushPreset, color?: RGBA): PDDocument {
  const brush = presetBrush(p, color);
  const w = Math.round(Math.min(6000, Math.max(360, brush.width * 30)));
  const h = Math.round((w * THUMB_H) / THUMB_W);
  const doc = createDocument({ width: w, height: h, frames: 1 });
  doc.settings.background = [...THUMB_PAPER] as RGBA;
  let lookId = doc.settings.defaultLook;
  const plan = planLook(doc, p);
  if (plan?.kind === 'add') {
    doc.looks.push(plan.look);
    doc.curves.push(...plan.curves);
    doc.assets.push(...plan.assets);
    lookId = plan.look.id;
  } else if (plan?.kind === 'existing') lookId = plan.lookId;
  const path = sCurvePath(w, h);
  const seed = 7;
  const stroke: Stroke = {
    id: newId('s'), kind: 'ink', surface: doc.nodes.find((n) => n.type === 'surface')!.id, look: lookId,
    color: [...brush.color] as RGBA, seed,
    curve: { type: 'bezier', closed: false, count: path.points.length / 9, points: path.points },
    channels: buildChannelCurves(testSamples(path, brush), brush, seed),
  };
  doc.strokes.push(stroke);
  doc.layers[0].drawings[0].strokes.push(stroke.id);
  return doc;
}

let engine: Promise<Engine | null> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function thumbEngine(): Promise<Engine | null> {
  engine ??= (async () => {
    try {
      const c = document.createElement('canvas');
      c.width = THUMB_W;
      c.height = THUMB_H;
      return await createEngine(c);
    } catch (e) {
      console.warn('[brush library] thumbnails need WebGPU', e);
      return null;
    }
  })();
  return engine;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Render a thumbnail PNG data URL (null without WebGPU). Renders one at a time. */
export function renderThumbnail(p: BrushPreset): Promise<string | null> {
  // a GPU readback can stall (page not drawing yet, device lost): time out, drop the engine, let callers retry
  const job = queue.then(() =>
    Promise.race([
      renderNow(p),
      new Promise<never>((_, reject) =>
        setTimeout(() => {
          engine = null;
          reject(new Error('thumbnail render timed out'));
        }, 12000),
      ),
    ]),
  );
  queue = job.catch(() => undefined);
  return job;
}

function renderNow(p: BrushPreset): Promise<string | null> {
  return (async () => {
    const e = await thumbEngine();
    if (!e) return null;
    const doc = thumbDocument(p);
    e.setDocument(doc);
    if (doc.assets.length) {
      // sprites / ribbon textures load asynchronously: prime them, then wait
      await renderPreviewPng(e, doc, 0, THUMB_W).catch(() => undefined);
      await sleep(300);
      e.setDocument(doc);
    }
    const png = await renderPreviewPng(e, doc, 0, THUMB_W);
    return bytesToDataUrl(png, 'image/png');
  })();
}
