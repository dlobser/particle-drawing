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
  // held for the playback scenario
  (drawing as { length: number }).length = Math.max(drawing.length, 48);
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
  /** Mean time per frame when frames are queued back to back (GPU throughput when GPU-bound). */
  tputMs?: number;
  /** GPU timestamp span of the last frames (ms), when the device has timestamp queries. */
  gpuMs?: number;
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
  // queued back to back: throughput
  const t1 = performance.now();
  for (let i = 0; i < frames; i++) engine.renderFrame(time, { ...opts, ...(vary?.(i + 3 + frames) ?? {}) });
  await engine.device.queue.onSubmittedWorkDone();
  const tputMs = (performance.now() - t1) / frames;
  await new Promise((r) => setTimeout(r, 50));
  return { label, dots, width: w, height: h, ms, cpuMs: cpu / frames, tputMs, gpuMs: engine.stats.gpuMs, frames, adapter: (engine as { adapterName?: string }).adapterName };
}

/** Scenarios timed by benchInPage. */
export type BenchScenario = 'live' | 'still' | 'pan' | 'zoom' | 'drawing' | 'edit' | 'cold' | 'play';

/**
 * Create a separate engine on a detached canvas, load a bench copy of `base` with `strokes` strokes
 * and time scenarios (`frames` renders each). Returns the results and destroys the engine.
 *  live: no caches (every dot every frame); still: image cache steady state; pan: the 2D view moves
 *  every frame; zoom: zooms every frame; drawing: a pen stroke grows on top; edit: one stroke in the
 *  middle changes every frame (a Look slider / manipulator); cold: first frame after loading.
 */
export async function benchInPage(
  base: PDDocument,
  o: { strokes?: number; width?: number; height?: number; frames?: number; lod?: number; autoBake?: boolean; scenarios?: BenchScenario[]; boil?: boolean } = {},
): Promise<BenchResult[]> {
  const { createEngine } = await import('../engine');
  const canvas = document.createElement('canvas');
  canvas.width = o.width ?? 1920;
  canvas.height = o.height ?? 1080;
  const engine = await createEngine(canvas);
  const n = o.frames ?? 60;
  const view = (panX = 0, zoom = 1) => ({ view: { panX, panY: 0, zoom, rotation: 0, flip: false } });
  try {
    const doc = benchDocument(base, o.strokes ?? 300, 0, o.autoBake ?? false);
    if (o.boil) {
      // animated grain: every frame is a different picture (one cached image per frame)
      const look = doc.looks.find((l) => l.id === doc.settings.defaultLook);
      for (const st of look?.styles ?? []) if (st.type === 'particles') (st as Record<string, unknown>).grain = { ...((st as Record<string, unknown>).grain as object), mode: 'boil', hold: 1 };
    }
    engine.setDocument(doc);
    const out: BenchResult[] = [];
    const set = o.scenarios ?? ['cold', 'live', 'still', 'pan', 'zoom', 'drawing', 'edit'];
    for (const sc of set) {
      // let navigation / edit windows of the previous scenario expire and caches settle
      await new Promise((r) => setTimeout(r, 450));
      engine.renderFrame(0, view());
      await engine.device.queue.onSubmittedWorkDone();
      if (sc === 'cold') {
        engine.setDocument(doc);
        const t0 = performance.now();
        const st = engine.renderFrame(0, view());
        await engine.device.queue.onSubmittedWorkDone();
        out.push({ label: 'cold (first frame)', dots: st.dots, width: canvas.width, height: canvas.height, ms: performance.now() - t0, cpuMs: st.cpuMs, frames: 1, adapter: engine.adapterName });
      }
      if (sc === 'live') out.push(await timeFrames(engine, 'live (no caches)', n, 0, { ...view(), lod: o.lod ?? 1, imageCache: false }));
      if (sc === 'still') out.push(await timeFrames(engine, 'still', n, 0, view()));
      if (sc === 'pan') out.push(await timeFrames(engine, 'pan every frame', n, 0, {}, (i) => view(i * 3)));
      if (sc === 'zoom') out.push(await timeFrames(engine, 'zoom every frame', n, 0, {}, (i) => view(0, 1 + i * 0.01)));
      if (sc === 'drawing') {
        const surface = doc.strokes[0]?.surface ?? '';
        engine.live.begin({ surfaceId: surface, lookId: doc.settings.defaultLook, layerId: doc.layers[0].id, color: [0.9, 0.2, 0.1, 1], seed: 7, baseWidth: 24 });
        let k = 0;
        const r = await timeFrames(engine, 'drawing (pen stroke on top)', n, 0, view(), () => {
          for (let j = 0; j < 4; j++, k++) engine.live.append([-700 + k * 4, Math.sin(k * 0.05) * 200, 0], { pressure: 0.8 } as never);
          return {};
        });
        engine.live.end();
        out.push(r);
      }
      if (sc === 'play') {
        // two loops over 24 frames: the first renders (and caches) each frame, the second plays from images
        for (const loop of [1, 2]) {
          let cpu = 0, dots = 0;
          const t0 = performance.now();
          for (let f = 0; f < 24; f++) {
            const st = engine.renderFrame(f, view());
            cpu += st.cpuMs;
            dots = Math.max(dots, st.dots);
            await engine.device.queue.onSubmittedWorkDone();
          }
          out.push({ label: `playback loop ${loop}${o.boil ? ' (boil grain)' : ''}`, dots, width: canvas.width, height: canvas.height, ms: (performance.now() - t0) / 24, cpuMs: cpu / 24, frames: 24, gpuMs: engine.stats.gpuMs, adapter: engine.adapterName });
        }
      }
      if (sc === 'edit') {
        const target = doc.strokes[Math.floor(doc.strokes.length / 2)];
        const r = await timeFrames(engine, 'edit one stroke every frame', n, 0, view(), (i) => {
          (target.color as number[])[0] = 0.5 + 0.4 * Math.sin(i);
          engine.invalidate([target.id]);
          return {};
        });
        out.push(r);
      }
    }
    return out;
  } finally {
    engine.destroy();
    engine.device.destroy();
  }
}

/** One-line summary of bench results. */
export function formatBench(r: BenchResult[]): string {
  return r.map((x) => `${x.label}: ${x.ms.toFixed(1)} ms serial, ${(x.tputMs ?? 0).toFixed(1)} ms queued, gpu ${(x.gpuMs ?? 0).toFixed(1)} (cpu ${x.cpuMs.toFixed(1)}), ${x.dots.toLocaleString()} live dots, ${x.width}x${x.height}`).join(String.fromCharCode(10));
}

/** The engine factory, re-exported so console snippets get the current (hot-reloaded) module. */
export { createEngine } from '../engine';
/** Dot evaluation path switch ('compute' pre-pass or per-vertex), for A/B timing and pixel checks. */
export { particlePath } from '../styles/particles.style';
/** Onion source hook (bench scenes with ghosts). */
export { setOnionSource, defaultOnionSettings } from '../onion';
/** A fresh document to build bench scenes on (production builds have no window.__pd). */
export { createDocument } from '../../core/defaults';
