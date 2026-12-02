/**
 * Headless engine for hosts (the Forge node, the test harness): its own canvases and WebGPU device,
 * a document copy, exact-time renders into canvases. No React, no editor imports.
 *
 *   const pd = await createHeadlessEngine({ width: 1920, height: 1080 });
 *   await pd.loadProject('/web/pdraw/projects/shot.pdraw');   // URL, .pdraw bytes, JSON text or object
 *   await pd.whenReady();                                     // sprites / textures decoded
 *   const r = pd.renderFrame(1.5, { passes: ['color', 'depth'] });   // seconds (or { frame: 36 })
 *   gl.texImage2D(..., r.color)                               // same task: the canvas holds this frame
 *
 * renderFrame is synchronous: WebGPU work is submitted and the canvases' current textures hold the
 * frame until the task ends, so a texImage2D / drawImage in the same task copies exactly this frame
 * (the browser waits for the GPU). Colour is premultiplied RGBA; depth and id use passes/depthPack.ts.
 */
import '../core';
import { SETTINGS_ID, type CollectionName, type PDDocument } from '../core/types';
import { loadDocument, parseDocument } from '../core/serialize';
import { markStructureChanged } from '../core/lookup';
import { setByPath, clone } from '../core/path';
import { changedIds, clampExposed, exposedList, withExposedOverrides, type ExposedParam } from '../core/exposed';
import { createEngine, type Engine } from '../engine/engine';
import { isZip, readPdraw } from '../io/package/pdraw';
import { strokeIdForCode } from '../engine/passes/depthPack';
import { LINK_CHANNEL, LinkReceiver, isLinkMessage, type LinkMessage, type ReceiveResult } from './protocol';

export type PassName = 'color' | 'depth' | 'id';
export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
export type ProjectSource = string | ArrayBuffer | Uint8Array | Blob | PDDocument | Record<string, unknown>;

export interface RenderRequest {
  /** 'Render Camera' (default: the project's active render camera, cuts included) or a camera's name / id. */
  camera?: string;
  /** Passes to draw (default ['color']). */
  passes?: PassName[];
  /** Output size: 'project' (default) or explicit pixels. */
  size?: 'project' | { width: number; height: number };
  /** Dot count multiplier (overrides settings.render.quality; default the project's). */
  quality?: number;
  /** Accumulation passes (default the project's). */
  accumulation?: number;
  /** 'transparent' (default) drops the project background's alpha; 'project' keeps it. */
  background?: 'transparent' | 'project';
  /** Depth packing range [near, far] in units (default: the camera's clip range). */
  depthRange?: [number, number];
}

export interface RenderResult {
  color?: AnyCanvas;
  depth?: AnyCanvas;
  id?: AnyCanvas;
  width: number;
  height: number;
  /** Project frame rendered (fractional for sub-frame times). */
  frame: number;
  /** Depth range used for packing. */
  depthRange: [number, number];
  /** Document version the frame shows. */
  version: number;
}

export interface ExposedInfo extends ExposedParam {
  /** Current override (undefined = the project's own value). */
  value?: number;
}

export interface ProjectInfo {
  title: string;
  fps: number;
  frames: number;
  width: number;
  height: number;
  cameras: { id: string; name: string }[];
  exposed: ExposedInfo[];
}

export type FrameTime = number | { frame: number } | { seconds: number };

export interface HeadlessEngine {
  readonly device: GPUDevice;
  /** A project is loaded and its assets have settled (see whenReady). */
  readonly ready: boolean;
  /** Bumps on every document change (load, live edit, exposed value). */
  readonly version: number;
  readonly canvases: { color: AnyCanvas; depth: AnyCanvas; id: AnyCanvas };
  loadProject(source: ProjectSource, title?: string): Promise<ProjectInfo>;
  /** Resolves when image assets have loaded (or after a timeout); call after loadProject. */
  whenReady(timeoutMs?: number): Promise<void>;
  info(): ProjectInfo | null;
  /** Render at an exact time: a number is seconds; { frame } is a project frame. Synchronous. */
  renderFrame(time: FrameTime, opts?: RenderRequest): RenderResult;
  /** Apply a live-link message (protocol.ts). Returns what changed and any reply to send. */
  applyChange(msg: LinkMessage): ReceiveResult & { changed: boolean };
  /** Join the same-origin BroadcastChannel and follow the editor (on = true), or leave it. */
  link(on: boolean, onChange?: (info: ProjectInfo | null) => void): void;
  readonly linked: boolean;
  listExposed(): ExposedInfo[];
  /** Override an exposed parameter (undefined / NaN clears it). Returns true when the value changed. */
  setExposed(name: string, value: number | undefined): boolean;
  /** Stroke id for an id-pass code (passes/depthPack.ts). */
  strokeIdForCode(code: number): string | null;
  dispose(): void;
}

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

const decoder = new TextDecoder();

/** Parse a project from any supported source into a normalised document. */
export async function loadProjectDocument(source: ProjectSource): Promise<PDDocument> {
  if (typeof source === 'string') {
    const s = source.trim();
    if (s.startsWith('{')) return parseDocument(s);
    const res = await fetch(s, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Could not load ${s}: ${res.status} ${res.statusText}`);
    return bytesToDocument(new Uint8Array(await res.arrayBuffer()));
  }
  if (source instanceof ArrayBuffer) return bytesToDocument(new Uint8Array(source));
  if (source instanceof Uint8Array) return bytesToDocument(source);
  if (typeof Blob !== 'undefined' && source instanceof Blob) return bytesToDocument(new Uint8Array(await source.arrayBuffer()));
  return loadDocument(structuredClone(source));
}

function bytesToDocument(b: Uint8Array): PDDocument {
  return isZip(b) ? readPdraw(b) : parseDocument(decoder.decode(b));
}

const isImageAsset = (a: { dataUrl?: unknown }) => typeof a.dataUrl === 'string' && a.dataUrl.startsWith('data:image/');

export async function createHeadlessEngine(opts: { width?: number; height?: number } = {}): Promise<HeadlessEngine> {
  const w0 = Math.max(1, Math.round(opts.width ?? 512)), h0 = Math.max(1, Math.round(opts.height ?? 512));
  const color = makeCanvas(w0, h0), depth = makeCanvas(w0, h0), id = makeCanvas(w0, h0);
  const engine = await createEngine(color as HTMLCanvasElement);
  const auxCtx = (c: AnyCanvas) => {
    const ctx = (c as HTMLCanvasElement).getContext('webgpu');
    if (!ctx) throw new Error('No WebGPU canvas context for an aux pass');
    ctx.configure({ device: engine.device, format: 'rgba8unorm', alphaMode: 'premultiplied' });
    return ctx;
  };
  return new Headless(engine, { color, depth, id }, auxCtx(depth), auxCtx(id));
}

class Headless implements HeadlessEngine {
  version = 0;
  private source: PDDocument | null = null;
  private effective: PDDocument | null = null;
  private working: PDDocument | null = null;
  private values: Record<string, number> = {};
  private renderKey = '';
  private settingsMemo: { src: PDDocument['settings']; key: string; cam?: string; out: PDDocument['settings'] } | null = null;
  private title = '';
  private assetsSettled = false;
  private loadEvents = 0;
  private receiver = new LinkReceiver();
  private channel: BroadcastChannel | null = null;
  private onLinkChange?: (info: ProjectInfo | null) => void;

  constructor(
    private engine: Engine,
    readonly canvases: { color: AnyCanvas; depth: AnyCanvas; id: AnyCanvas },
    private depthCtx: GPUCanvasContext,
    private idCtx: GPUCanvasContext,
  ) {
    engine.onNeedsRedraw = () => {
      this.loadEvents++;
      this.version++;
    };
  }

  get device() {
    return this.engine.device;
  }
  get ready() {
    return !!this.source && this.assetsSettled;
  }
  get linked() {
    return !!this.channel;
  }

  async loadProject(source: ProjectSource, title?: string): Promise<ProjectInfo> {
    const doc = await loadProjectDocument(source);
    this.title = title ?? (typeof source === 'string' && !source.trim().startsWith('{') ? source.split(/[\\/]/).pop() ?? '' : 'project');
    this.setSource(doc, true);
    return this.info()!;
  }

  private setSource(doc: PDDocument, full: boolean) {
    this.source = doc;
    // pins of parameters that are no longer exposed are dropped
    const names = new Set(exposedList(doc).map((e) => e.name));
    for (const k of Object.keys(this.values)) if (!names.has(k)) delete this.values[k];
    if (full) this.assetsSettled = false;
    this.rebuild(full);
  }

  async whenReady(timeoutMs = 4000): Promise<void> {
    if (!this.source) throw new Error('No project loaded');
    // a first render starts sprite / texture decoding; each image asset reports twice (sprites, ribbons)
    this.renderFrame({ frame: 0 }, { size: { width: 16, height: 16 } });
    const want = this.source.assets.filter(isImageAsset).length * 2;
    const start = this.loadEvents, t0 = performance.now();
    while (this.loadEvents - start < want && performance.now() - t0 < timeoutMs) await new Promise((r) => setTimeout(r, 20));
    await this.engine.device.queue.onSubmittedWorkDone();
    this.assetsSettled = true;
    this.version++;
  }

  info(): ProjectInfo | null {
    const d = this.source;
    if (!d) return null;
    return {
      title: this.receiver.title ?? this.title,
      fps: d.settings.fps,
      frames: d.settings.frames,
      width: d.settings.width,
      height: d.settings.height,
      cameras: d.nodes.filter((n) => n.type === 'camera').map((n) => ({ id: n.id, name: n.name })),
      exposed: this.listExposed(),
    };
  }

  listExposed(): ExposedInfo[] {
    return this.source ? exposedList(this.source).map((e) => ({ ...e, value: this.values[e.name] })) : [];
  }

  setExposed(name: string, value: number | undefined): boolean {
    const e = this.source ? exposedList(this.source).find((x) => x.name === name) : undefined;
    if (!e) return false;
    const v = typeof value === 'number' && Number.isFinite(value) ? clampExposed(e, value) : undefined;
    if (v === this.values[name]) return false;
    if (v === undefined) delete this.values[name];
    else this.values[name] = v;
    this.rebuild(false);
    return true;
  }

  strokeIdForCode(code: number): string | null {
    return this.source ? strokeIdForCode(code, this.source.strokes.map((s) => s.id)) : null;
  }

  /** Render-only settings (camera, background, quality) on top of the exposed overrides. */
  private renderSettings(doc: PDDocument, key: string): PDDocument {
    const [camera, background, quality] = JSON.parse(key) as [string, string, number | null];
    const cam = camera && camera !== 'Render Camera' ? doc.nodes.find((n) => n.type === 'camera' && (n.id === camera || n.name === camera)) : undefined;
    if (!cam && background !== 'transparent' && quality === null) return doc;
    // same inputs, same settings object (so a pin change does not look like a settings edit)
    const m = this.settingsMemo;
    if (m && m.src === doc.settings && m.key === key && m.cam === cam?.id) return { ...doc, settings: m.out };
    const settings = clone(doc.settings);
    if (cam) settings.cameraCuts = [{ t: -1e9, camera: cam.id }];
    if (background === 'transparent' && Array.isArray(settings.background)) settings.background = [settings.background[0], settings.background[1], settings.background[2], 0];
    if (quality !== null) setByPath(settings, 'render.quality', quality);
    this.settingsMemo = { src: doc.settings, key, cam: cam?.id, out: settings };
    return { ...doc, settings };
  }

  private rebuild(full: boolean) {
    if (!this.source) return;
    const next = this.renderSettings(withExposedOverrides(this.source, this.values), this.renderKey || JSON.stringify(['', 'transparent', null]));
    if (full || !this.working || !this.effective) {
      this.working = { ...next };
      this.engine.setDocument(this.working);
    } else {
      const { ids, structural } = changedIds(this.effective, next);
      const w = this.working as Record<string, unknown>;
      for (const k of Object.keys(w)) if (!(k in next)) delete w[k];
      Object.assign(w, next);
      if (structural) markStructureChanged(this.working);
      // top-level fields outside the collections (drivers, exposed...) have no id: refresh everything they touch
      const topChanged = Object.keys(next).some((k) => !['settings', 'nodes', 'layers', 'strokes', 'looks', 'curves', 'tracks', 'assets'].includes(k) && (next as Record<string, unknown>)[k] !== (this.effective as Record<string, unknown>)[k]);
      if (topChanged) this.engine.invalidate('all');
      else if (ids.length) this.engine.invalidate(ids.includes(SETTINGS_ID) ? 'all' : ids, structural);
    }
    this.effective = next;
    this.version++;
  }

  renderFrame(time: FrameTime, opts: RenderRequest = {}): RenderResult {
    const doc = this.source;
    if (!doc) throw new Error('No project loaded');
    const fps = Math.max(1, doc.settings.fps);
    const frame = typeof time === 'number' ? time * fps : 'frame' in time ? time.frame : time.seconds * fps;
    const key = JSON.stringify([opts.camera ?? '', opts.background ?? 'transparent', typeof opts.quality === 'number' ? opts.quality : null]);
    if (key !== this.renderKey) {
      this.renderKey = key;
      this.rebuild(false);
    }
    const size = opts.size && opts.size !== 'project' ? opts.size : { width: doc.settings.width, height: doc.settings.height };
    const W = Math.max(1, Math.round(size.width)), H = Math.max(1, Math.round(size.height));
    const passes = new Set(opts.passes ?? ['color']);
    for (const c of [this.canvases.color, this.canvases.depth, this.canvases.id]) {
      if (c.width !== W) c.width = W;
      if (c.height !== H) c.height = H;
    }
    let range: [number, number] = opts.depthRange ?? [0, 0];
    const aux = passes.has('depth') || passes.has('id')
      ? {
        depth: passes.has('depth') ? this.depthCtx.getCurrentTexture().createView() : undefined,
        id: passes.has('id') ? this.idCtx.getCurrentTexture().createView() : undefined,
        depthRange: opts.depthRange,
        onRange: (n: number, f: number) => (range = [n, f]),
      }
      : undefined;
    this.engine.renderFrame(frame, {
      final: true,
      ghosts: false,
      imageCache: false,
      clearColor: [0, 0, 0, 0],
      accumulation: typeof opts.accumulation === 'number' && opts.accumulation > 0 ? { passes: Math.round(opts.accumulation) } : undefined,
      aux,
    });
    return {
      color: passes.has('color') ? this.canvases.color : undefined,
      depth: passes.has('depth') ? this.canvases.depth : undefined,
      id: passes.has('id') ? this.canvases.id : undefined,
      width: W,
      height: H,
      frame,
      depthRange: range,
      version: this.version,
    };
  }

  applyChange(msg: LinkMessage): ReceiveResult & { changed: boolean } {
    const r = this.receiver.receive(this.source, msg);
    if (!r.doc) return { ...r, changed: false };
    const doc = msg.type === 'snapshot' ? loadDocument(r.doc) : r.doc;
    const full = msg.type === 'snapshot' || !this.source;
    this.setSource(doc, full);
    // a snapshot may bring new images: they decode in the background (the version bumps when they land)
    if (full) this.assetsSettled = true;
    return { ...r, doc, changed: true };
  }

  link(on: boolean, onChange?: (info: ProjectInfo | null) => void): void {
    this.onLinkChange = onChange ?? this.onLinkChange;
    if (!on) {
      this.channel?.close();
      this.channel = null;
      return;
    }
    if (this.channel || typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(LINK_CHANNEL);
    ch.onmessage = (e) => {
      if (!isLinkMessage(e.data)) return;
      const r = this.applyChange(e.data);
      if (r.hello) ch.postMessage(r.hello);
      if (r.changed) this.onLinkChange?.(this.info());
    };
    this.channel = ch;
    ch.postMessage({ type: 'hello' });
  }

  dispose(): void {
    this.link(false);
    this.engine.destroy();
    this.source = this.effective = this.working = null;
  }
}

/** Collections a patch may touch (re-exported for hosts). */
export type { CollectionName };
