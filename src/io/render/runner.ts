/**
 * Runs one render job with the engine: for every frame, every output pass and every tile, render
 * offscreen with `renderFrame(time, { target, accumulation })`, read back, then encode and hand files to
 * the sink. Time is always the frame number (+ sub-frame offset), never the wall clock, so a render is the
 * same every time.
 *
 * Accumulation passes and motion blur use the engine's native accumulation (float per-layer accumulators,
 * per-pass seeds and jitter, combine / compensate / dot scale from the project, Looks and layers that opt
 * out drawn once) with the PROJECT's passes (Quality panel), the number the progressive viewport converges
 * to; render motion blur multiplies them by the sub-frames, spread over the shutter, centred on the frame
 * (settings.ts `engineAccumulation` / `fileRenderOptions`). The CPU `Accumulator` only averages
 * supersampling blocks in linear light and encodes 8/16-bit output.
 *
 * Engine options used: `fileRenderOptions` (final: true, lod: false, ghosts: false, accumulation,
 * densityScale, tessellation; bakes per the project's render.useBakes) + camera, view (tiles /
 * supersampling), target, aux (depth / stroke-id passes). Depth effects, forces, smears, fluid, echo and
 * symmetry are document data and are never switched off for a render.
 * The engine has no background / layer-isolate options, so background off and per-layer passes override
 * the document's background alpha / layer visibility synchronously around each renderFrame call.
 * `settings.comp` renders that comp (core/comps compView; the open comp when unset): the job works on the
 * comp's view, which the engine draws through RenderOptions.document.
 */
import { cameraFromNode, type CameraState } from '../../engine/camera';
import type { Engine, RenderOptions } from '../../engine/engine';
import { evaluateScene } from '../../engine/evaluate';
import { activeRenderCameraId } from '../../engine/scene/cameras';
import type { CameraNode, PDDocument } from '../../core/types';
import { compView, isCompView } from '../../core/comps/model';
import { ffmpegPattern, safeFilePart } from '../naming';
import { projectBaseName } from '../projectFiles';
import { videoExtension } from '../ffmpeg';
import { Accumulator } from './color';
import { encodeWav, renderAudio } from './audio';
import { helperMakeVideo, type HelperInfo } from './helperClient';
import { encodePng } from './png';
import { encodePngAsync } from './pngPool';
import { defaultRenderSettings, extensionFor, fileRenderOptions, frameFileName, outputSize, type PassId, type RenderSettings } from './settings';
import type { FrameSink } from './sinks';
import { planTiles, tileView, type Tile } from './tiles';
import { WebCodecsVideo } from './webcodecs';

export interface JobControl {
  paused: boolean;
  cancelled: boolean;
}

export interface JobProgress {
  frame: number;
  index: number;
  total: number;
  /** ms per finished frame (running mean). */
  msPerFrame: number;
  status: string;
}

export interface RunResult {
  done: number[];
  failed: Map<number, string>;
  warnings: string[];
  where: string;
  video?: string;
}

export interface RunDeps {
  engine: Engine;
  doc: PDDocument;
  frames: number[];
  settings: RenderSettings;
  sink: FrameSink;
  helper: HelperInfo | null;
  control: JobControl;
  onProgress?(p: JobProgress): void;
  /** Called after a frame is done (or failed). */
  onFrame?(frame: number, error?: string): void;
  /** For Playblast / video-only renders: write the video somewhere else (download). */
  deliverVideo?(blob: Blob, name: string): Promise<string>;
}

const align256 = (n: number) => Math.ceil(n / 256) * 256;

/** Offscreen target + readback buffer for one tile size. */
class TileTarget {
  texture: GPUTexture;
  readback: GPUBuffer;
  rowBytes: number;
  constructor(private device: GPUDevice, format: GPUTextureFormat, readonly w: number, readonly h: number) {
    this.texture = device.createTexture({ label: 'render tile', size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING });
    this.rowBytes = align256(w * 4);
    this.readback = device.createBuffer({ label: 'render readback', size: this.rowBytes * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }
  async read(): Promise<Uint8Array> {
    const enc = this.device.createCommandEncoder({ label: 'render readback' });
    enc.copyTextureToBuffer({ texture: this.texture }, { buffer: this.readback, bytesPerRow: this.rowBytes }, [this.w, this.h]);
    this.device.queue.submit([enc.finish()]);
    await this.readback.mapAsync(GPUMapMode.READ);
    const copy = new Uint8Array(this.readback.getMappedRange()).slice();
    this.readback.unmap();
    return copy;
  }
  destroy() {
    this.texture.destroy();
    this.readback.destroy();
  }
}

export interface Overrides {
  background?: boolean;
  /** Only this layer is visible (per-layer split). */
  soloLayer?: string;
}

/** Apply document overrides for the duration of a synchronous call. */
export function withOverrides<T>(doc: PDDocument, o: Overrides, fn: () => T): T {
  const bg = doc.settings.background;
  const vis = doc.layers.map((l) => l.visible);
  try {
    if (o.background === false) doc.settings.background = [bg[0], bg[1], bg[2], 0];
    if (o.soloLayer) for (const l of doc.layers) l.visible = l.id === o.soloLayer ? l.visible : false;
    return fn();
  } finally {
    doc.settings.background = bg;
    doc.layers.forEach((l, i) => (l.visible = vis[i]));
  }
}

/** Camera to render through at a time ('' = active render camera incl. cuts). */
function cameraAt(doc: PDDocument, camId: string, time: number): CameraState | undefined {
  if (!camId) return undefined;
  const scene = evaluateScene(doc, time);
  const node = scene.nodes.get(camId) as CameraNode | undefined;
  const world = scene.worldMatrices.get(camId);
  if (!node || node.type !== 'camera' || !world) return undefined;
  return cameraFromNode(node, world, doc.settings.height);
}

export function cameraName(doc: PDDocument, camId: string, frame: number): string {
  const id = camId || activeRenderCameraId(doc.nodes, doc.settings, frame);
  const n = doc.nodes.find((x) => x.id === id);
  return safeFilePart(n?.name ?? 'camera');
}

export interface RenderedFrame {
  width: number;
  height: number;
  acc: Accumulator;
  /** Packed depth (passes/depthPack.ts) at output size, when asked for. */
  depth?: Uint8Array;
  /** Depth range used for the packing (near, far in units). */
  depthRange?: [number, number];
  /** Packed stroke ids (passes/depthPack.ts) at output size, when asked for. */
  strokeId?: Uint8Array;
}

export interface AuxRequest {
  depth?: boolean;
  strokeId?: boolean;
}

/** Copy the top-left source pixel of each ss x ss block of an RGBA8 tile into an output image (ids and depth are never averaged). */
function placeNearest(out: Uint8Array, outW: number, outH: number, src: Uint8Array, rowBytes: number, sw: number, sh: number, ox: number, oy: number, ss: number) {
  const ow = Math.floor(sw / ss), oh = Math.floor(sh / ss);
  for (let y = 0; y < oh && oy + y < outH; y++) {
    for (let x = 0; x < ow && ox + x < outW; x++) {
      const si = y * ss * rowBytes + x * ss * 4;
      const di = ((oy + y) * outW + ox + x) * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = src[si + 3];
    }
  }
}

/**
 * Render one picture (all tiles; accumulation and motion blur inside the engine) into an accumulator,
 * plus the depth / stroke-id passes when asked. Exposed for previews and tests in the running app.
 */
export async function renderAccumulated(engine: Engine, doc: PDDocument, frame: number, s: RenderSettings, overrides: Overrides, control?: JobControl, aux: AuxRequest = {}): Promise<RenderedFrame> {
  const { width, height } = outputSize(s, doc);
  const ss = Math.max(1, Math.min(4, Math.floor(s.supersample)));
  const maxDim = engine.device.limits.maxTextureDimension2D;
  const maxTile = Math.floor(Math.min(maxDim, 4096) / ss);
  const tiles = planTiles(width, height, maxTile);
  const targets = new Map<string, TileTarget>();
  const targetFor = (t: Tile, kind: string, format: GPUTextureFormat) => {
    const key = `${kind}:${t.w * ss}x${t.h * ss}`;
    let tt = targets.get(key);
    if (!tt) targets.set(key, (tt = new TileTarget(engine.device, format, t.w * ss, t.h * ss)));
    return tt;
  };
  const bgra = engine.format.startsWith('bgra');
  const acc = new Accumulator(width, height);
  const { time, options: base } = fileRenderOptions(frame, s, doc);
  // a comp that is not open (runRender passes its view): the engine draws that document
  if (isCompView(doc)) base.document = doc;
  const out: RenderedFrame = { width, height, acc };
  if (aux.depth) out.depth = new Uint8Array(width * height * 4);
  if (aux.strokeId) out.strokeId = new Uint8Array(width * height * 4);
  // one depth range for every tile of the frame: the render camera's near / far at the frame
  const camera = cameraAt(doc, s.camera, time);
  try {
    if (control?.cancelled) throw new Error('cancelled');
    for (const tile of tiles) {
      const tt = targetFor(tile, 'beauty', engine.format);
      const dt = aux.depth ? targetFor(tile, 'depth', 'rgba8unorm') : null;
      const it = aux.strokeId ? targetFor(tile, 'id', 'rgba8unorm') : null;
      const view = tileView(tile, width, height, doc.settings.width, doc.settings.height, ss);
      // cameraId: depth effects, depth sorting and bakes follow a chosen camera too (not only the projection)
      const opts: RenderOptions = { ...base, camera, cameraId: s.camera || undefined, view, target: { view: tt.texture.createView(), width: tt.w, height: tt.h } };
      if (dt || it) {
        const auxTargets = {
          depth: dt?.texture.createView(), id: it?.texture.createView(), depthRange: out.depthRange,
          onRange: (n: number, f: number) => (out.depthRange ??= [n, f]),
        };
        // depth / ids describe the frame itself: with motion blur the beauty's base time is shifted, so
        // they get their own single-pass render at the frame (its beauty is overwritten below)
        if (time !== frame) withOverrides(doc, overrides, () => engine.renderFrame(frame, { ...opts, accumulation: { passes: 1 }, aux: auxTargets }));
        else opts.aux = auxTargets;
      }
      withOverrides(doc, overrides, () => engine.renderFrame(time, opts));
      const px = await tt.read();
      acc.addTile(px, tt.w, tt.h, tt.rowBytes, bgra, tile.x, tile.y, ss);
      if (dt && out.depth) placeNearest(out.depth, width, height, await dt.read(), dt.rowBytes, dt.w, dt.h, tile.x, tile.y, ss);
      if (it && out.strokeId) placeNearest(out.strokeId, width, height, await it.read(), it.rowBytes, it.w, it.h, tile.x, tile.y, ss);
    }
    acc.endSample();
  } finally {
    for (const t of targets.values()) t.destroy();
  }
  return out;
}

async function encodeImage(pixels8or16: Uint8Array | Uint16Array, w: number, h: number, s: RenderSettings): Promise<Uint8Array | Blob> {
  if (s.format === 'png8' || s.format === 'png16') return encodePngAsync(w, h, pixels8or16);
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d')!;
  g.putImageData(new ImageData(new Uint8ClampedArray(pixels8or16.buffer as ArrayBuffer, pixels8or16.byteOffset, pixels8or16.byteLength), w, h), 0, 0);
  return canvas.convertToBlob({ type: s.format === 'jpg' ? 'image/jpeg' : 'image/webp', quality: s.quality });
}

type PlanOutput = 'beauty' | 'alpha' | 'depth' | 'strokeId';

/**
 * Which renders a pass list needs: beauty (also serves alpha matte, depth and stroke id, which the engine
 * draws in the same call), one per layer for 'layers'.
 */
function renderPlan(s: RenderSettings, doc: PDDocument): { pass: PassId | string; overrides: Overrides; outputs: PlanOutput[] }[] {
  const plan: { pass: PassId | string; overrides: Overrides; outputs: PlanOutput[] }[] = [];
  const passes = s.renderPasses.length ? s.renderPasses : ['beauty' as PassId];
  const outs: PlanOutput[] = [];
  for (const p of ['beauty', 'alpha', 'depth', 'strokeId'] as const) if (passes.includes(p)) outs.push(p);
  if (outs.length) plan.push({ pass: 'beauty', overrides: { background: s.background }, outputs: outs });
  if (passes.includes('layers')) {
    for (const l of doc.layers) if (l.visible !== false) plan.push({ pass: `layer-${safeFilePart(l.name || l.id)}`, overrides: { background: false, soloLayer: l.id }, outputs: ['beauty'] });
  }
  return plan;
}

/** Render a job's frames to the sink (and optionally a video). */
export async function runRender(d: RunDeps): Promise<RunResult> {
  const { engine, frames, settings: s, sink, control } = d;
  // the comp to render (its own size, frames, cameras, audio); the open comp is the document itself
  const doc = s.comp ? (compView(d.doc, s.comp) ?? d.doc) : d.doc;
  const warnings: string[] = [];
  const failed = new Map<number, string>();
  const done: number[] = [];
  const project = safeFilePart(projectBaseName(doc));
  const bits: 8 | 16 = s.format === 'png16' ? 16 : 8;
  const plan = renderPlan(s, doc);
  let depthRangeNoted = false;
  const wantVideo = s.output !== 'frames';
  const wantFrames = s.output !== 'video';
  const useFfmpeg = wantVideo && (s.videoRoute === 'ffmpeg' || (s.videoRoute === 'auto' && sink.kind === 'helper' && !!d.helper?.ffmpeg));
  if (s.videoRoute === 'ffmpeg' && !d.helper?.ffmpeg) throw new Error(d.helper ? 'ffmpeg was not found on the helper machine (install it and put it on PATH)' : 'ffmpeg needs the local helper (npm run helper)');
  // ffmpeg reads the PNG beauty frames from disk, so they are written even for "video only"
  const writeFrames = wantFrames || useFfmpeg;
  if (useFfmpeg && s.format !== 'png8' && s.format !== 'png16') warnings.push('ffmpeg video is made from PNG frames; switch the format to PNG.');
  const { width, height } = outputSize(s, doc);
  const sorted = [...frames].sort((a, b) => a - b);
  const first = sorted[0] ?? 0, last = sorted[sorted.length - 1] ?? 0;
  const bg = doc.settings.background;

  let web: WebCodecsVideo | null = null;
  let videoNote: string | undefined;
  const audio = wantVideo && s.audio ? await renderAudio(doc, first, last).catch(() => null) : null;
  if (wantVideo && !useFfmpeg) {
    web = new WebCodecsVideo(width, height, doc.settings.fps);
    await web.begin(audio);
  }
  const t0 = performance.now();
  let videoIndex = 0;
  try {
    for (let i = 0; i < sorted.length; i++) {
      const frame = sorted[i];
      while (control.paused && !control.cancelled) await new Promise((r) => setTimeout(r, 100));
      if (control.cancelled) break;
      d.onProgress?.({ frame, index: i, total: sorted.length, msPerFrame: i ? (performance.now() - t0) / i : 0, status: `frame ${frame}` });
      try {
        const cam = cameraName(doc, s.camera, frame);
        for (const p of plan) {
          const r = await renderAccumulated(engine, doc, frame, s, p.overrides, control, { depth: p.outputs.includes('depth'), strokeId: p.outputs.includes('strokeId') });
          for (const out of p.outputs) {
            if (out === 'depth' || out === 'strokeId') {
              // packed 8-bit RGBA (engine passes/depthPack.ts), always lossless PNG
              const px = out === 'depth' ? r.depth : r.strokeId;
              if (!writeFrames || !px) continue;
              const name = frameFileName({ ...s, format: 'png8' }, { project, camera: cam, pass: out === 'depth' ? 'depth' : 'strokeid', frame });
              await sink.write(name, await encodePngAsync(r.width, r.height, px));
              if (out === 'depth' && r.depthRange && !depthRangeNoted) {
                depthRangeNoted = true;
                warnings.push(`Depth pass: linear depth ${r.depthRange[0].toFixed(2)}..${r.depthRange[1].toFixed(2)} units packed as 16 bits in R (coarse) + G (fine), white = near; B = coverage.`);
              }
              continue;
            }
            const passName = out === 'alpha' ? 'alpha' : String(p.pass);
            if (writeFrames) {
              const px = out === 'alpha' ? r.acc.alphaMatte(bits) : r.acc.output({ bits, alpha: s.alpha, over: s.format === 'jpg' ? bg : null });
              const file = await encodeImage(px, r.width, r.height, s);
              await sink.write(frameFileName(s, { project, camera: cam, pass: passName, frame }), file);
            }
            if (web && out === 'beauty' && p.pass === 'beauty') {
              const opaque = r.acc.output({ bits: 8, alpha: 'straight', over: bg }) as Uint8Array;
              await web.add(opaque, videoIndex++);
            }
          }
        }
        done.push(frame);
        d.onFrame?.(frame);
      } catch (e) {
        if (control.cancelled) break;
        const msg = (e as Error)?.message ?? String(e);
        failed.set(frame, msg);
        d.onFrame?.(frame, msg);
        if (web) throw e; // a video cannot skip frames
      }
    }

    if (!control.cancelled && wantVideo) {
      if (web) {
        const blob = await web.finish();
        const name = `${s.name || project}.mp4`;
        videoNote = d.deliverVideo ? await d.deliverVideo(blob, name) : name;
        if (!d.deliverVideo) await sink.write(name, blob);
        videoNote += ` (${web.codec}${web.audioCodec ? ` + ${web.audioCodec}` : ''})`;
      } else if (useFfmpeg && done.length) {
        d.onProgress?.({ frame: last, index: sorted.length, total: sorted.length, msPerFrame: 0, status: 'ffmpeg…' });
        let audioName: string | null = null;
        if (audio) {
          audioName = 'audio.wav';
          await sink.write(audioName, encodeWav(audio));
        }
        const pattern = ffmpegPattern(s.template, { project, camera: cameraName(doc, s.camera, first), pass: 'beauty', ext: extensionFor(s.format) });
        const step = Math.max(1, Math.floor(s.step));
        if (step > 1) warnings.push('ffmpeg reads consecutive frame numbers; with step > 1 only the first run of frames is used.');
        const res = await helperMakeVideo({
          job: (sink as { job?: string }).job ?? s.name,
          pattern,
          start: first,
          fps: doc.settings.fps / step,
          codec: s.codec,
          quality: s.videoQuality,
          audio: audioName,
          out: `${s.name || project}.${videoExtension(s.codec)}`,
        });
        if (!res.ok) warnings.push(`ffmpeg failed: ${res.log.slice(-400)}`);
        videoNote = res.ok ? res.out : undefined;
      }
    }
    const where = control.cancelled ? 'cancelled' : await sink.finish();
    if (control.cancelled) sink.abort();
    return { done, failed, warnings, where, video: videoNote };
  } catch (e) {
    web?.abort();
    sink.abort();
    throw e;
  }
}

/** Small PNG preview of a frame (for thumbs/preview.png in packages). */
export async function renderPreviewPng(engine: Engine, doc: PDDocument, frame: number, maxSize = 512): Promise<Uint8Array> {
  const k = Math.min(1, maxSize / Math.max(doc.settings.width, doc.settings.height));
  const s: RenderSettings = {
    ...defaultRenderSettings(doc),
    resolution: 'percent',
    percent: k * 100,
    background: true,
  };
  const r = await renderAccumulated(engine, doc, frame, s, { background: true });
  const px = r.acc.output({ bits: 8, alpha: 'straight', over: null });
  return encodePng(r.width, r.height, px as Uint8Array, { level: 6 });
}
