/**
 * The WebGPU engine. No React, no editor imports.
 *
 *   const engine = await createEngine(canvas);   // throws EngineUnavailableError without WebGPU
 *   engine.setDocument(doc);
 *   engine.invalidate(changedIds);               // after commands (connectEngineToStore does this)
 *   engine.renderFrame(frame, { view });         // time is in frames
 *
 * Pipeline per frame: evaluate (tracks, hierarchy) -> bake dirty strokes into the shared sample
 * buffer (+ modifiers) -> build style items -> each registered render style draws, per layer.
 */
import { mat4 } from 'gl-matrix';
import { readParam } from '../core/properties/resolve';
import type { DocStore } from '../core/store';
import type { Id, Look, LookStyle, PDDocument, RGBA, Vec3 } from '../core/types';
import { SAMPLE_FLOATS } from './bake/layout';
import { BakeCache } from './bake/cache';
import { LiveStrokeBuilder, type LiveChannels } from './bake/live';
import { identityView, viewMatrix2D, type CameraState, type FrameSize, type ViewProjection, type ViewTransform } from './camera';
import { evaluateScene, type EvaluatedScene } from './evaluate';
import { frameView } from './frameCamera';
import { requestGpu } from './gpu/device';
import { LutAtlas } from './gpu/luts';
import { GrowableBuffer } from './gpu/records';
import { SpriteAtlas } from './gpu/sprites';
import { modifiers } from './modifiers';
import { copyNeedsParams, copyParamStroke, type CopyMatrix } from './modifiers/symmetry.mod';
import { BackgroundPass } from './passes/background';
import { pickStrokeAt, projectBaked, type PickCandidate } from './pick';
import { COMMON_WGSL } from './shaders/common.wgsl';
import { StrokeParamTable } from './reveal/table';
import { STROKE_PARAMS_WGSL } from './reveal/reveal.wgsl';
import { orderStrokesForView } from './scene/depth';
import { curvedSurface, reframeOnSurface } from './scene/surfaceFrames';
import { renderStyles, type GpuShared, type StyleItem, type StyleRenderer } from './styles';
import { getOnionSource, ghostItems, OnionGhosts, planGhosts, type GhostEntry, type OnionStyle } from './onion';

export interface RenderOptions {
  /** Camera override (e.g. a work camera). Default: the document's render camera at this time. */
  camera?: CameraState;
  /** 2D view transform (pan/zoom/rotate/flip). Never moves the camera. */
  view?: ViewTransform;
  /** Render into a texture instead of the canvas (format must equal engine.format). */
  target?: { view: GPUTextureView; width: number; height: number };
  /** Accumulation pass seed (0 for a normal frame). */
  passSeed?: number;
  /** Colour outside the project frame. */
  clearColor?: RGBA;
  /**
   * Onion skin ghosts (default true for canvas renders). Ghosts are never drawn into a `target`
   * (exports, thumbnails): pass false as well from any other render meant for files.
   */
  ghosts?: boolean;
}

export interface FrameStats {
  strokes: number;
  dots: number;
  segments: number;
  bakes: number;
  cpuMs: number;
}

export interface LiveStrokeParams {
  surfaceId: Id;
  lookId: Id;
  layerId: Id;
  color: RGBA;
  seed: number;
  /** Width used to fix the live dot spacing (usually the brush base width). */
  baseWidth: number;
}

/**
 * Extra instances of the live (pen) stroke, e.g. live symmetry copies drawn under the pen. Matrices
 * are applied after the live stroke's model, like modifier copies. Set by the editor (symmetry/live.ts).
 */
export type LiveCopiesProvider = (scene: EvaluatedScene, model: mat4, params: LiveStrokeParams) => Float32Array[];
let liveCopiesProvider: LiveCopiesProvider | null = null;
export function setLiveCopiesProvider(fn: LiveCopiesProvider | null): void {
  liveCopiesProvider = fn;
}

export interface LiveStrokeApi {
  begin(p: LiveStrokeParams): void;
  /** Append a pen point in the surface's local space with its channel values. */
  append(point: Vec3, channels: LiveChannels): void;
  /** Drop the live stroke (call after committing the real stroke). */
  end(): void;
  readonly active: boolean;
}

export interface Engine {
  readonly canvas: HTMLCanvasElement;
  readonly format: GPUTextureFormat;
  readonly device: GPUDevice;
  setDocument(doc: PDDocument): void;
  /** Mark objects changed. Strokes re-bake; curve/look/asset changes refresh LUTs and sprites. */
  invalidate(ids: Iterable<Id> | 'all', structural?: boolean): void;
  renderFrame(time: number, opts?: RenderOptions): FrameStats;
  readonly live: LiveStrokeApi;
  /** Stroke id under a canvas pixel in the last rendered frame. */
  pickStroke(px: number, py: number, tolerancePx?: number): Id | null;
  /** Canvas-px polyline [x, y, halfWidthPx]* of a stroke in the last rendered frame. */
  strokeOutline(id: Id): Float32Array | null;
  /** Camera and matrices of the last rendered frame. */
  readonly lastFrame: { scene: EvaluatedScene; vp: ViewProjection; size: FrameSize } | null;
  readonly stats: FrameStats;
  /** Called when something async (sprite load) needs a redraw. */
  onNeedsRedraw?: () => void;
  destroy(): void;
}

export { EngineUnavailableError } from './gpu/device';

export async function createEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  const gpu = await requestGpu();
  return new WebGpuEngine(canvas, gpu.device, gpu.format);
}

/** Keep an engine in sync with a DocStore. Returns unsubscribe. */
export function connectEngineToStore(engine: Engine, store: DocStore): () => void {
  engine.setDocument(store.doc);
  return store.subscribe((c) => {
    if (c.reset) engine.setDocument(store.doc);
    else engine.invalidate(c.ids, c.structural);
  });
}

const FRAME_UNIFORM_BYTES = 160;

class WebGpuEngine implements Engine {
  private doc: PDDocument | null = null;
  private context: GPUCanvasContext;
  private cache = new BakeCache();
  private luts = new LutAtlas();
  private sprites: SpriteAtlas;
  private background: BackgroundPass;
  private frameUniform: GPUBuffer;
  private sampleBuffer: GrowableBuffer;
  private lutBuffer: GrowableBuffer;
  /** Per-stroke parameter blocks (group 0 binding 5), see reveal/params.ts. */
  private strokeParams = new StrokeParamTable();
  private strokeParamBuffer: GrowableBuffer;
  private frameLayout: GPUBindGroupLayout;
  private frameBindGroup: GPUBindGroup | null = null;
  private renderers = new Map<string, StyleRenderer>();
  private warnedStyles = new Set<string>();
  private liveState: { builder: LiveStrokeBuilder; params: LiveStrokeParams; offset: number; capacity: number; uploadedFrom: number } | null = null;
  private pickCands: PickCandidate[] = [];
  private needsLutRebuild = true;
  /** Onion skin ghost cache; epoch bumps when looks/curves/nodes/settings change (ghosts re-render). */
  private onion: OnionGhosts;
  private onionEpoch = 0;
  lastFrame: Engine['lastFrame'] = null;
  stats: FrameStats = { strokes: 0, dots: 0, segments: 0, bakes: 0, cpuMs: 0 };
  onNeedsRedraw?: () => void;
  readonly live: LiveStrokeApi;

  constructor(readonly canvas: HTMLCanvasElement, readonly device: GPUDevice, readonly format: GPUTextureFormat) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('Could not get a WebGPU canvas context');
    this.context = ctx;
    this.context.configure({ device, format, alphaMode: 'premultiplied' });
    device.addEventListener('uncapturederror', (e) => console.error('[engine] WebGPU error:', (e as GPUUncapturedErrorEvent).error.message));
    void device.lost.then((info) => console.error('[engine] device lost:', info.message));

    this.sprites = new SpriteAtlas(device);
    this.sprites.onLoaded = () => this.onNeedsRedraw?.();
    this.background = new BackgroundPass(device, format);
    this.onion = new OnionGhosts(device, format);
    this.frameUniform = device.createBuffer({ label: 'frame', size: FRAME_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampleBuffer = new GrowableBuffer(device, 'samples', this.cache.arena.cpu.byteLength);
    this.lutBuffer = new GrowableBuffer(device, 'luts', 256 * 4 * 16);
    this.strokeParamBuffer = new GrowableBuffer(device, 'stroke params', this.strokeParams.data.byteLength);
    const vf = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    this.frameLayout = device.createBindGroupLayout({
      label: 'frame group 0',
      entries: [
        { binding: 0, visibility: vf, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 5, visibility: vf, buffer: { type: 'read-only-storage' } },
      ],
    });

    const mods = modifiers.all().filter((m) => m.wgsl);
    const shared: GpuShared = {
      device,
      format,
      frameLayout: this.frameLayout,
      commonWgsl: COMMON_WGSL + STROKE_PARAMS_WGSL,
      modifierWgsl: {
        code: mods.map((m) => m.wgsl!.code).join('\n'),
        apply: mods.map((m) => `p = ${m.wgsl!.fn}(p, ctx);`).join('\n  '),
      },
      lutIndex: (id) => this.luts.lookup(id),
      spriteLayer: (ref) => this.sprites.layer(ref),
    };
    for (const def of renderStyles.all()) {
      try {
        this.renderers.set(def.id, def.createRenderer(shared));
      } catch (e) {
        console.error(`[engine] render style "${def.id}" failed to initialise`, e);
      }
    }
    this.live = this.createLiveApi();
  }

  setDocument(doc: PDDocument) {
    this.doc = doc;
    this.cache.invalidateAll();
    this.cache.retain(new Set(doc.strokes.map((s) => s.id)));
    this.needsLutRebuild = true;
    this.onionEpoch++;
  }

  invalidate(ids: Iterable<Id> | 'all', structural = false) {
    if (ids === 'all') {
      this.cache.invalidateAll();
      this.needsLutRebuild = true;
      this.onionEpoch++;
      return;
    }
    const list = [...ids];
    this.cache.invalidate(list);
    const doc = this.doc;
    if (!doc) return;
    if (list.some((id) => id === 'settings' || [doc.looks, doc.curves, doc.nodes, doc.assets].some((c) => c.some((o) => o.id === id)))) this.onionEpoch++;
    if (structural) {
      this.cache.retain(new Set(doc.strokes.map((s) => s.id)));
      this.needsLutRebuild = true;
    } else if (list.some((id) => doc.curves.some((c) => c.id === id))) {
      this.needsLutRebuild = true;
    }
  }

  renderFrame(time: number, opts: RenderOptions = {}): FrameStats {
    const t0 = performance.now();
    const doc = this.doc;
    const width = opts.target?.width ?? this.canvas.width;
    const height = opts.target?.height ?? this.canvas.height;
    if (!doc || width < 1 || height < 1) return this.stats;

    // 1 evaluate
    const scene = evaluateScene(doc, time);
    const view = opts.view ?? identityView();
    const fv = frameView(scene, width, height, view, opts.camera);

    if (this.needsLutRebuild) {
      this.luts.rebuild(doc);
      this.needsLutRebuild = false;
    }
    this.sprites.sync(doc.assets);

    // onion skin ghosts: rendered (or reused) into their own textures before the main frame
    this.renderOnion(doc, scene, fv, opts, width, height);

    // 2 bake (dirty strokes only) and 3 modifiers
    this.cache.bakesThisFrame = 0;
    const ctx = { doc, scene, time, frame: scene.frame };
    const items = new Map<string, StyleItem[]>();
    const pickCands: PickCandidate[] = [];
    const defaultLook = scene.looks.get(doc.settings.defaultLook);
    this.strokeParams.begin();
    // draw order: per-layer stroke order, or back-to-front for layers set to sort by depth (scene/depth.ts)
    const ordered = orderStrokesForView(scene.strokes, fv.camera, (es) => {
      const b = this.cache.get(es, ctx).baked;
      const o = Math.floor(b.count / 2) * SAMPLE_FLOATS;
      return [b.data[o], b.data[o + 1], b.data[o + 2]];
    });
    for (const es of ordered) {
      const entry = this.cache.get(es, ctx);
      const paramSlot = this.strokeParams.add(es.stroke, entry.baked.length, time / Math.max(1, scene.settings.fps));
      const look = scene.looks.get(es.stroke.look) ?? defaultLook;
      const models = entry.baked.copies.length
        ? [es.model, ...entry.baked.copies.map((c) => mat4.multiply(mat4.create(), es.model, c as mat4))]
        : [es.model];
      for (let ci = 0; ci < models.length; ci++) {
        const model = models[ci];
        // per-copy variation (symmetry): own grain seed per copy when asked
        const copy = ci > 0 ? (entry.baked.copies[ci - 1] as CopyMatrix) : undefined;
        const seedOffset = copy?.seedOffset ?? 0;
        // per-copy draw-on delay / fade (symmetry): the copy gets its own parameter slot
        const slot = copyNeedsParams(copy)
          ? this.strokeParams.add(copyParamStroke(es.stroke, copy!, doc, time), entry.baked.length, time / Math.max(1, scene.settings.fps))
          : paramSlot;
        this.addStyleItems(items, look, {
          strokeId: es.stroke.id,
          seed: (es.stroke.seed + seedOffset) >>> 0,
          layerIndex: es.layerIndex,
          sampleOffset: entry.offset,
          sampleCount: entry.baked.count,
          length: entry.baked.length,
          meanWidth: entry.baked.meanWidth,
          meanDensity: entry.baked.meanDensity,
          model: model as Float32Array,
          paramSlot: slot,
        });
      }
      // copies pick as their source stroke (clicking a symmetry copy selects the original)
      // echo copies (modifiers/echo.mod.ts) pick as their source stroke too
      const pickId = (es.stroke.__echo as { source?: Id } | undefined)?.source ?? es.stroke.id;
      for (const model of models) pickCands.push({ id: pickId, data: entry.baked.data, count: entry.baked.count, model });
    }
    this.addLiveItems(items, scene);
    this.pickCands = pickCands;

    // uploads
    this.uploadShared();
    this.writeFrameUniform(fv.vp, fv.size, scene, opts.passSeed ?? 0);

    // 4 draw
    let dots = 0, segments = 0;
    for (const [type, list] of items) {
      const r = this.renderers.get(type);
      if (!r) continue;
      r.prepare(list, { doc, scene, time, frame: scene.frame });
    }
    for (const [type, r] of this.renderers) {
      if (!items.has(type)) r.prepare([], { doc, scene, time, frame: scene.frame });
      if (type === 'particles') dots += r.instanceCount();
      else segments += r.instanceCount();
    }

    const encoder = this.device.createCommandEncoder({ label: 'frame' });
    const targetView = opts.target?.view ?? this.context.getCurrentTexture().createView();
    const clear = opts.clearColor ?? [0.16, 0.16, 0.18, 1];
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: targetView, loadOp: 'clear', storeOp: 'store', clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] } }],
    });
    this.background.encode(pass, viewMatrix2D(view, fv.size), scene.settings.background);
    if (!opts.target) this.onion.encode(pass, false);
    const layerCount = Math.max(doc.layers.length, 1);
    for (let li = 0; li < layerCount; li++) {
      for (const [, r] of this.renderers) r.encode(pass, this.frameBindGroup!, li);
    }
    if (!opts.target) this.onion.encode(pass, true);
    pass.end();
    this.device.queue.submit([encoder.finish()]);

    this.lastFrame = { scene, vp: fv.vp, size: fv.size };
    this.stats = { strokes: scene.strokes.length, dots, segments, bakes: this.cache.bakesThisFrame, cpuMs: performance.now() - t0 };
    return this.stats;
  }

  private addStyleItems(items: Map<string, StyleItem[]>, look: Look | undefined, base: Omit<StyleItem, 'style' | 'lookId'>) {
    if (!look) return;
    look.styles.forEach((style: LookStyle) => {
      if (readParam<boolean>(style, `style:${style.type}`, 'enabled') === false) return;
      if (!this.renderers.has(style.type)) {
        if (!this.warnedStyles.has(style.type)) {
          this.warnedStyles.add(style.type);
          console.warn(`[engine] no renderer registered for style "${style.type}"`);
        }
        return;
      }
      let list = items.get(style.type);
      if (!list) items.set(style.type, (list = []));
      list.push({ ...base, style, lookId: look.id });
    });
  }

  private addLiveItems(items: Map<string, StyleItem[]>, scene: EvaluatedScene) {
    const live = this.liveState;
    if (!live || live.builder.count < 1 || !this.doc) return;
    const b = live.builder;
    const needed = b.count;
    if (needed > live.capacity) {
      this.cache.arena.release(live.offset, live.capacity);
      live.capacity = Math.max(needed * 2, 1024);
      live.offset = this.cache.arena.alloc(live.capacity);
      live.uploadedFrom = 0;
    }
    // curved surfaces: frames from the shape for the changed samples (final cross-section while drawing)
    const curved = curvedSurface(scene.nodes.get(live.params.surfaceId));
    if (curved) reframeOnSurface(b.data, live.uploadedFrom, needed, curved);
    this.cache.arena.write(live.offset, b.data, live.uploadedFrom, needed);
    live.uploadedFrom = Math.max(0, needed - 2);

    let width = 0;
    for (let i = 0; i < needed; i++) width += b.data[i * SAMPLE_FLOATS + 3];
    const layerIndex = Math.max(0, this.doc.layers.findIndex((l) => l.id === live.params.layerId));
    const model = (scene.worldMatrices.get(live.params.surfaceId) as mat4 | undefined) ?? mat4.create();
    const liveCopies = liveCopiesProvider ? liveCopiesProvider(scene, model, live.params) : [];
    const liveModels = [model, ...liveCopies.map((c) => mat4.multiply(mat4.create(), model, c as mat4))];
    const look = scene.looks.get(live.params.lookId) ?? scene.looks.get(this.doc.settings.defaultLook);
    const density = look?.styles.find((s) => s.type === 'particles');
    const d = density ? readParam<number>(density, 'style:particles', 'density') : 1;
    for (const m of liveModels) {
      this.addStyleItems(items, look, {
        strokeId: '__live__',
        seed: live.params.seed,
        layerIndex,
        sampleOffset: live.offset,
        sampleCount: needed,
        length: b.length,
        meanWidth: width / needed,
        meanDensity: 1,
        model: m as Float32Array,
        liveDotSpacing: 1 / Math.max(1e-6, d * Math.max(0.1, live.params.baseWidth)),
      });
    }
  }

  private createLiveApi(): LiveStrokeApi {
    const self = this;
    return {
      begin(p) {
        if (self.liveState) this.end();
        const capacity = 2048;
        self.liveState = { builder: new LiveStrokeBuilder(p.color), params: p, offset: self.cache.arena.alloc(capacity), capacity, uploadedFrom: 0 };
      },
      append(point, channels) {
        const s = self.liveState;
        if (!s) return;
        const from = s.builder.push(point, channels);
        s.uploadedFrom = Math.min(s.uploadedFrom, from);
      },
      end() {
        const s = self.liveState;
        if (!s) return;
        self.cache.arena.release(s.offset, s.capacity);
        self.liveState = null;
      },
      get active() {
        return self.liveState !== null;
      },
    };
  }

  private uploadShared() {
    const arena = this.cache.arena;
    let rebind = !this.frameBindGroup;
    if (arena.grew || this.sampleBuffer.ensure(arena.cpu.byteLength)) {
      this.sampleBuffer.ensure(arena.cpu.byteLength);
      this.device.queue.writeBuffer(this.sampleBuffer.buffer, 0, arena.cpu, 0, arena.usedSamples * SAMPLE_FLOATS);
      arena.takeDirty();
      arena.grew = false;
      rebind = true;
    } else {
      const d = arena.takeDirty();
      if (d) this.device.queue.writeBuffer(this.sampleBuffer.buffer, d.from * SAMPLE_FLOATS * 4, arena.cpu, d.from * SAMPLE_FLOATS, (d.to - d.from) * SAMPLE_FLOATS);
    }
    rebind = this.strokeParamBuffer.ensure(this.strokeParams.byteLength) || rebind;
    this.device.queue.writeBuffer(this.strokeParamBuffer.buffer, 0, this.strokeParams.data, 0, this.strokeParams.byteLength / 4);
    if (this.luts.dirty) {
      rebind = this.lutBuffer.ensure(this.luts.data.byteLength) || rebind;
      this.device.queue.writeBuffer(this.lutBuffer.buffer, 0, this.luts.data);
      this.luts.dirty = false;
    }
    if (rebind) {
      this.frameBindGroup = this.device.createBindGroup({
        label: 'frame',
        layout: this.frameLayout,
        entries: [
          { binding: 0, resource: { buffer: this.frameUniform } },
          { binding: 1, resource: { buffer: this.sampleBuffer.buffer } },
          { binding: 2, resource: { buffer: this.lutBuffer.buffer } },
          { binding: 3, resource: this.sprites.view },
          { binding: 4, resource: this.sprites.sampler },
          { binding: 5, resource: { buffer: this.strokeParamBuffer.buffer } },
        ],
      });
    }
  }

  private writeFrameUniform(vp: ViewProjection, size: FrameSize, scene: EvaluatedScene, passSeed: number) {
    const f = new Float32Array(FRAME_UNIFORM_BYTES / 4);
    const u = new Uint32Array(f.buffer);
    f.set(vp.view as Float32Array, 0);
    f.set(vp.proj as Float32Array, 16);
    f[32] = size.canvasW;
    f[33] = size.canvasH;
    f[34] = vp.pxScale;
    f[35] = scene.time;
    f[36] = scene.frame;
    f[37] = scene.settings.fps;
    u[38] = passSeed >>> 0;
    this.device.queue.writeBuffer(this.frameUniform, 0, f);
  }

  pickStroke(px: number, py: number, tolerancePx = 6): Id | null {
    const lf = this.lastFrame;
    if (!lf) return null;
    return pickStrokeAt(this.pickCands, lf.vp, lf.size, px, py, tolerancePx);
  }

  strokeOutline(id: Id): Float32Array | null {
    const lf = this.lastFrame;
    const c = this.pickCands.find((p) => p.id === id);
    if (!lf || !c) return null;
    return projectBaked(c, lf.vp, lf.size);
  }

  // ---- onion skin (see onion/). Each ghost: strokes of one drawing per layer, evaluated at its own
  // frame, rendered at reduced dot count into a cached texture, composited in the main pass.
  private renderOnion(doc: PDDocument, scene: EvaluatedScene, fv: { vp: ViewProjection; size: FrameSize }, opts: RenderOptions, width: number, height: number) {
    const source = getOnionSource();
    const req = !opts.target && opts.ghosts !== false && source ? source(doc, scene.frame) : null;
    const plans = req ? planGhosts(doc, scene.frame, req.settings, req.activeLayerId) : [];
    if (!req || !plans.length) {
      this.onion.clear();
      return;
    }
    const viewKey = `${width}x${height}|${Array.from(fv.vp.view as Float32Array).join(',')}|${Array.from(fv.vp.proj as Float32Array).join(',')}|${this.onionEpoch}`;
    const scenes = new Map<number, EvaluatedScene>([[scene.frame, scene]]);
    const sceneAt = (f: number) => {
      let s = scenes.get(f);
      if (!s) scenes.set(f, (s = evaluateScene(doc, f)));
      return s;
    };
    const reqs = plans.map((plan) => {
      const strokes = this.ghostStrokes(doc, plan.entries, sceneAt);
      const contentKey = `${viewKey}|${plan.key}|` + strokes.map((g) => `${g.es.stroke.id}:${g.es.animated ? 'a' + g.scene.frame : g.entry.version}`).join(',');
      return { plan, contentKey, render: (target: GPUTextureView) => this.drawGhost(target, strokes, fv, req.settings.style, plans.length) };
    });
    this.onion.update(reqs, width, height, req.settings.placement === 'front');
  }

  private ghostStrokes(doc: PDDocument, entries: GhostEntry[], sceneAt: (f: number) => EvaluatedScene) {
    const out: { es: EvaluatedScene['strokes'][number]; scene: EvaluatedScene; entry: ReturnType<BakeCache['get']> }[] = [];
    for (const e of entries) {
      const scene = sceneAt(e.frame);
      const drawing = doc.layers.find((l) => l.id === e.layerId)?.drawings.find((d) => d.id === e.drawingId);
      if (!drawing) continue;
      const ids = new Set(drawing.strokes);
      const ctx = { doc, scene, time: scene.time, frame: scene.frame };
      for (const es of scene.strokes) if (es.layer.id === e.layerId && ids.has(es.stroke.id)) out.push({ es, scene, entry: this.cache.get(es, ctx) });
    }
    return out;
  }

  private drawGhost(target: GPUTextureView, strokes: ReturnType<WebGpuEngine['ghostStrokes']>, fv: { vp: ViewProjection; size: FrameSize }, style: OnionStyle, ghostCount: number) {
    const doc = this.doc;
    if (!doc || !strokes.length) return this.clearTarget(target);
    const items = new Map<string, StyleItem[]>();
    this.strokeParams.begin();
    for (const { es, scene, entry } of strokes) {
      const paramSlot = this.strokeParams.add(es.stroke, entry.baked.length, scene.time / Math.max(1, scene.settings.fps));
      const look = scene.looks.get(es.stroke.look) ?? scene.looks.get(doc.settings.defaultLook);
      const models = [es.model, ...entry.baked.copies.map((c) => mat4.multiply(mat4.create(), es.model, c as mat4))];
      for (const model of models) {
        this.addStyleItems(items, look, {
          strokeId: es.stroke.id, seed: es.stroke.seed, layerIndex: es.layerIndex, sampleOffset: entry.offset,
          sampleCount: entry.baked.count, length: entry.baked.length, meanWidth: entry.baked.meanWidth,
          meanDensity: entry.baked.meanDensity, model: model as Float32Array, paramSlot,
        });
      }
    }
    const ghost = ghostItems(items, style, ghostCount);
    const scene = strokes[0].scene;
    this.uploadShared();
    this.writeFrameUniform(fv.vp, fv.size, scene, 0);
    for (const [type, r] of this.renderers) r.prepare(ghost.get(type) ?? [], { doc, scene, time: scene.time, frame: scene.frame });
    const encoder = this.device.createCommandEncoder({ label: 'onion ghost' });
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
    for (let li = 0; li < Math.max(doc.layers.length, 1); li++) for (const [, r] of this.renderers) r.encode(pass, this.frameBindGroup!, li);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  private clearTarget(target: GPUTextureView) {
    const encoder = this.device.createCommandEncoder({ label: 'onion clear' });
    encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] }).end();
    this.device.queue.submit([encoder.finish()]);
  }

  destroy() {
    this.onion.destroy();
    for (const r of this.renderers.values()) r.destroy();
    this.sprites.destroy();
    this.background.destroy();
    this.frameUniform.destroy();
    this.sampleBuffer.destroy();
    this.lutBuffer.destroy();
    this.strokeParamBuffer.destroy();
    this.context.unconfigure();
  }
}
