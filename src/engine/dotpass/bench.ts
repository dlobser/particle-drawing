/**
 * Performance bench (dev tool, no editor imports). Builds a synthetic heavy scene as a *copy* of a
 * document (the real document and its autosave are never touched) and times frames on an engine.
 *
 * From the browser console of the dev server:
 *   const b = await import('/src/engine/dotpass/bench.ts');
 *   await b.benchInPage(window.__pd.docStore.doc, { strokes: 300, width: 1920, height: 1080 });
 */
import { buildChannelCurves, createBrush, createCell, type PenSample } from '../../core/brush';
import type { PDDocument, Stroke } from '../../core/types';
import { fitBezierPath } from '../../curves/fit';
import type { Engine, RenderOptions } from '../engine';

/** A wave stroke like Help > Add demo strokes (deterministic seed). */
export function benchStroke(i: number, surface: string, look: string): Stroke {
  const brush = createBrush({ width: 24, dynamics: [createCell('pressure', 'width', { min: 0.1, max: 1 })] });
  const y = -420 + ((i * 37) % 840);
  const samples: PenSample[] = [];
  for (let k = 0; k <= 120; k++) {
    const t = k / 120;
    samples.push({ x: -800 + t * 1600, y: y + Math.sin(t * Math.PI * 3 + i) * 120, z: 0, pressure: 0.3 + 0.7 * Math.sin(t * Math.PI), tiltX: 0, tiltY: 0, twist: 0, t: k * 8 });
  }
  const seed = (0x9e3779b1 * (i + 1)) >>> 0;
  const fit = fitBezierPath(samples.map((s) => [s.x, s.y, s.z]), { tolerance: 0.5 });
  const c = (i * 0.137) % 1;
  return {
    id: `bench${i}`,
    kind: 'ink',
    surface,
    look,
    color: [0.1 + 0.6 * c, 0.15, 0.6 - 0.4 * c, 1],
    seed,
    curve: { type: 'bezier', closed: false, count: fit.path.points.length / 9, points: fit.path.points },
    channels: buildChannelCurves(samples, brush, seed),
  } as Stroke;
}

/** A copy of `base` whose first layer's current drawing holds `count` synthetic strokes (plus its own). */
export function benchDocument(base: PDDocument, count: number, frame = 0, autoBake = false): PDDocument {
  const doc = structuredClone(base) as PDDocument;
  const layer = doc.layers[0];
  if (layer) (layer as { autoBake?: boolean }).autoBake = autoBake;
  (doc as { bakes?: unknown[] }).bakes = [];
  const drawing = layer?.drawings.find((d) => frame >= d.start && frame < d.start + d.length) ?? layer?.drawings[0];
  if (!layer || !drawing) throw new Error('bench: the document needs a layer with a drawing');
  const surface = doc.strokes[0]?.surface ?? (doc.nodes.find((n) => n.type === 'plane')?.id as string) ?? '';
  for (let i = 0; i < count; i++) {
    const s = benchStroke(i, surface, doc.settings.defaultLook);
    doc.strokes.push(s);
    drawing.strokes.push(s.id);
  }
  return doc;
}

export interface BenchResult {
  label: string;
  dots: number;
  width: number;
  height: number;
  /** Mean wall time per frame, render call + GPU done (serial). */
  ms: number;
  /** Mean CPU time inside renderFrame. */
  cpuMs: number;
  frames: number;
  adapter?: string;
}

/** Time `frames` renders, each awaited to GPU completion. `vary` changes options per frame (e.g. pan). */
export async function timeFrames(engine: Engine, label: string, frames: number, time: number, opts: RenderOptions = {}, vary?: (i: number) => RenderOptions): Promise<BenchResult> {
  const w = opts.target?.width ?? engine.canvas.width, h = opts.target?.height ?? engine.canvas.height;
  for (let i = 0; i < 3; i++) {
    engine.renderFrame(time, { ...opts, ...(vary?.(i) ?? {}) });
    await engine.device.queue.onSubmittedWorkDone();
  }
  let cpu = 0, dots = 0;
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
    const s = engine.renderFrame(time, { ...opts, ...(vary?.(i + 3) ?? {}) });
    cpu += s.cpuMs;
    dots = Math.max(dots, s.dots);
    await engine.device.queue.onSubmittedWorkDone();
  }
  const ms = (performance.now() - t0) / frames;
  return { label, dots, width: w, height: h, ms, cpuMs: cpu / frames, frames, adapter: (engine as { adapterName?: string }).adapterName };
}

/**
 * Create a separate engine on a detached canvas, load a bench copy of `base` with `strokes` strokes
 * and time a still frame (`frames` renders). Returns the result and destroys the engine.
 */
export async function benchInPage(base: PDDocument, o: { strokes?: number; width?: number; height?: number; frames?: number; lod?: number; autoBake?: boolean } = {}): Promise<BenchResult[]> {
  const { createEngine } = await import('../engine');
  const canvas = document.createElement('canvas');
  canvas.width = o.width ?? 1920;
  canvas.height = o.height ?? 1080;
  const engine = await createEngine(canvas);
  try {
    engine.setDocument(benchDocument(base, o.strokes ?? 300, 0, o.autoBake ?? false));
    const out: BenchResult[] = [];
    out.push(await timeFrames(engine, 'still (cache allowed)', o.frames ?? 60, 0, {}));
    out.push(await timeFrames(engine, 'live (no caches)', o.frames ?? 60, 0, { useBakes: false, lod: o.lod ?? 1, ...({ imageCache: false } as RenderOptions) }));
    out.push(await timeFrames(engine, 'pan', o.frames ?? 60, 0, {}, (i) => ({ view: { panX: i * 3, panY: 0, zoom: 1, rotation: 0, flip: false } })));
    return out;
  } finally {
    engine.destroy();
    engine.device.destroy();
  }
}
