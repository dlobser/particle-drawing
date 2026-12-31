/**
 * The WebGPU engine. No React, no editor imports.
 *
 *   const engine = await createEngine(canvas);   // throws EngineUnavailableError without WebGPU
 *   engine.setDocument(doc);
 *   engine.invalidate(changedIds);               // after commands (connectEngineToStore does this)
 *   engine.renderFrame(frame, { view });         // time is in frames
 *
 * Pipeline per frame: evaluate (tracks, hierarchy) -> bake dirty strokes into the shared sample
 * buffer (+ modifiers) -> style items in global draw order (passes/drawList.ts) -> draw groups,
 * layer by layer. A layer with opacity < 1, a blend mode or erase styles renders into its own target
 * and composites with its opacity and blend mode. Accumulation passes (accumulate/settings.ts)
 * render every layer N times into float targets and resolve; bakes (bakeimage/) replace covered
 * strokes with cached images at their layer's place.
 */
import { mat4 } from 'gl-matrix';
import { hashInts } from '../core/random';
import { readParam } from '../core/properties/resolve';
import type { DocStore } from '../core/store';
import { drawingAt } from '../core/defaults';
import type { Id, Look, LookStyle, PDDocument, RGBA, Stroke, Vec3 } from '../core/types';
import { shadeLiveSamples } from './modifiers/depthfx.mod';
import { SAMPLE_FLOATS, S_POS } from './bake/layout';
import { BakeCache, type BakeEntry } from './bake/cache';
import { LiveStrokeBuilder, type LiveChannels } from './bake/live';
import { FIT_MARGIN, identityView, viewMatrix2D, type CameraState, type FrameSize, type ViewProjection, type ViewTransform } from './camera';
import { evaluateScene, type EvaluatedScene, type EvaluatedStroke } from './evaluate';
import { frameView, sceneWithCamera } from './frameCamera';
import { requestGpu } from './gpu/device';
import { GpuTimer } from './gpu/timer';
import { LutAtlas } from './gpu/luts';
import { GrowableBuffer, REC_FLAG_NO_PASS_SEED, blendName } from './gpu/records';
import { hashBytes, readTextureRGBA8 } from './gpu/readback';
import { RibbonTextures, SpriteAtlas } from './gpu/sprites';
import { activeModifiers, modifiers, type ModifierContext } from './modifiers';
import { isSimpleMode } from '../core/simpleMode';
import { copyNeedsParams, copyParamStroke, type CopyMatrix } from './modifiers/symmetry.mod';
import { BackgroundPass } from './passes/background';
import { Compositor, TargetPool } from './passes/composite';
import { IMAGE_GROUP, assignDrawGroups, groupsByLayer, itemsByType, type DrawGroup, type OrderedItem } from './passes/drawList';
import { pickCandidateAt, projectBaked, projectRings, type PickCandidate } from './pick';
import { isFill } from '../core/fill';
import { fillTriangleSamples, type BakedFill } from './fill/bakeFill';
import { FILL_STYLE, fillStylesOf } from './fill/styles';
import { COMMON_WGSL } from './shaders/common.wgsl';
import { StrokeParamTable } from './reveal/table';
import { STROKE_PARAMS_WGSL } from './reveal/reveal.wgsl';
import { orderStrokesForView } from './scene/depth';
import { depthImageFromCandidates, type DepthImage } from './depthfx/depthImage';
import { renderAuxPasses, type AuxPassTargets } from './passes/auxPasses';
import { curvedSurface, reframeOnSurface } from './scene/surfaceFrames';
import { renderStyles, type FrameInfo, type GpuShared, type StyleItem, type StyleRenderer } from './styles';
import { getOnionSource, ghostItems, OnionGhosts, planGhosts, type GhostEntry, type OnionStyle } from './onion';
import {
  jitterProjection, passAlphaScale, passImageWeight, passJitter, passSeed, passTime, readAccumulation, resolveScale, viewportPasses, type AccumulationSettings,
} from './accumulate/settings';
import {
  VIEW_BAKE_MARGIN, bakesAtFrame, cameraKey, hashKey, readBakes, type BakeRecord,
} from './bakeimage/records';
import { BAKE_FORMAT, BakeImages, type BakeImage } from './bakeimage/images';
import { HotTracker, Hasher, longestPrefix, planRuns, runKey, viewDeltaExact, type CacheStroke } from './tilecache/deps';
import { ImageStore, type CacheImage } from './tilecache/store';
import { strokeTimeDependence } from './tilecache/timeDependence';
import { activeParamExtensions } from './reveal/table';
import { STROKE_PARAM_FLOATS } from './reveal/params';
import { liveDotSpacingFor, planDots } from './styles/particlePlan';
import { FeedbackPass, feedbackSettings, forceWarpGrid, planFeedback, planeProjectors, type FeedbackSettings } from './feedback/feedback';
import { prepareForces } from './forces/prepare';
import { detailOf, stepDetail, type DetailState, type FastWhen, type FrameSample } from './fastView';
import { toHalf } from './fluid/half';
import { DEPTH_FORMAT, MeshDrawPass, blockersIn, meshesToDraw } from './meshdraw/meshDraw';
import { passDepth } from './gpu/records';
import { lookRenderJson, resolveStrokeLook } from './lookResolve';
import { isSoundStyle } from '../core/sound/model';
import { MAX_COMP_DEPTH, rootDocument } from '../core/comps';
import { clipResolution, expandClips, renderClipScene, type ClipRender } from './comps/expand';
import { clipSourceOf, extensionSource, instanceChain, type ClipSource } from './comps/instances';
import { m4mul } from './scene/xform';

export interface RenderOptions {
  /** Camera override (e.g. a work camera). Default: the document's render camera at this time. */
  camera?: CameraState;
  /**
   * Render camera node to look through instead of the one the camera cuts pick (a pane's "look
   * through" choice, or a file render of one camera). Every scene evaluated for this frame (motion
   * blur sub-frames, ghosts, feedback history) uses it, so depth effects, depth sorting, view bakes
   * and the image cache follow that camera. Ignored when unknown. `camera` still wins for the view.
   */
  cameraId?: string;
  /** 2D view transform (pan/zoom/rotate/flip). Never moves the camera. */
  view?: ViewTransform;
  /** Render into a texture instead of the canvas (format must equal engine.format). */
  target?: { view: GPUTextureView; width: number; height: number };
  /**
   * Seed of one externally driven accumulation pass (callers that average passes themselves). With
   * a passSeed and no `accumulation` option the engine renders exactly one pass with this seed.
   */
  passSeed?: number;
  /** Colour outside the project frame. */
  clearColor?: RGBA;
  /**
   * Onion skin ghosts (default true for canvas renders). Ghosts are never drawn into a `target`
   * (exports, thumbnails): pass false as well from any other render meant for files.
   */
  ghosts?: boolean;
  /**
   * A final render for a file: full dot count (no level of detail), Quality multiplier, the project's
   * accumulation passes, bakes only when settings.render.useBakes is on, no ghosts.
   */
  final?: boolean;
  /** Accumulation overrides (passes, combine, shutter...). Defaults: project settings for final renders. */
  accumulation?: Partial<AccumulationSettings>;
  /** Fraction of dots to draw. Default: automatic for canvas renders (reduced while the view moves), else 1. */
  lod?: number | false;
  /** Composite valid bakes in place of their strokes. Default: canvas renders yes, target renders no. */
  useBakes?: boolean;
  /**
   * Automatic image cache (tilecache/): strokes that are not changing draw from cached images. Default:
   * on for canvas renders that are not final; file renders never use it.
   */
  imageCache?: boolean;
  /** Also produce a linear depth image (view-axis distance in units, Infinity = empty) of the frame's strokes. */
  depthImage?: (img: DepthImage) => void;
  /**
   * GPU depth / stroke-id passes into rgba8unorm views the size of the frame (passes/auxPasses.ts,
   * encoding in passes/depthPack.ts). Used by the Forge node and exports.
   */
  aux?: AuxPassTargets;
  /** Final-render quality: dot density multiplier (particle counts x this). Default 1. */
  densityScale?: number;
  /** Final-render quality: ribbon tessellation multiplier (station density x this). Default 1. */
  tessellation?: number;
  /**
   * Draw this document instead of the engine's for this frame: a comp view (core/comps compView) to render
   * a comp that is not open (file renders of the main comp, io/render/runner.ts). Ids are unique across the
   * project, so its strokes share the engine's caches safely.
   */
  document?: PDDocument;
}

export interface FrameStats {
  strokes: number;
  /** Dots drawn per pass. */
  dots: number;
  segments: number;
  /** Strokes re-baked this frame (curve bake). */
  bakes: number;
  cpuMs: number;
  /** Accumulation passes drawn this frame (progressive viewport: passes so far). */
  passes?: number;
  /** Estimated covered pixels per pass by dots (fill cost) and that divided by the canvas area. */
  fillPx?: number;
  overdraw?: number;
  /** GPU time of the previous frame (submit to done), ms. */
  gpuMs?: number;
  /** Level of detail used (1 = all dots). */
  lod?: number;
  /** Strokes drawn from bake images. */
  bakedStrokes?: number;
  /** Automatic image cache (tilecache/) counters for this frame; absent when the cache was not used. */
  cache?: ImageCacheStats;
}

export interface ImageCacheStats {
  /** Strokes drawn from cached images / drawn live this frame. */
  cachedStrokes: number;
  liveStrokes: number;
  /** Cached runs found / rendered (fully or incrementally) this frame. */
  hits: number;
  rendered: number;
  incremental: number;
  /** Strokes that turned hot (changing) since the engine started. */
  invalidations: number;
  images: number;
  bytes: number;
}

export interface BakeStatus {
  id: Id;
  name: string;
  layer: Id;
  strokes: number;
  state: 'valid' | 'stale' | 'hidden';
  auto: boolean;
}

export interface LiveStrokeParams {
  surfaceId: Id;
  lookId: Id;
  layerId: Id;
  color: RGBA;
  seed: number;
  /** Width used to fix the live dot spacing (usually the brush base width). */
  baseWidth: number;
  /** Surface units per brush unit (1 on the home plane): keeps the dot count the same on any surface. */
  unitScale?: number;
  /** Live sample spacing in surface units (about one canvas pixel; default the bake spacing). */
  spacing?: number;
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
  /**
   * Pen-up: keep the current live stroke on screen while its fit runs (the next begin() starts a new
   * one). Returns a handle for release(), called right after the real stroke is committed.
   */
  hold(): number;
  release(handle: number): void;
  readonly active: boolean;
}

export interface Engine {
  readonly canvas: HTMLCanvasElement;
  readonly format: GPUTextureFormat;
  readonly device: GPUDevice;
  /** GPU capabilities that change how passes accumulate. */
  readonly features: { float32Blendable: boolean };
  /** WebGPU adapter in use (vendor, architecture, description). */
  readonly adapterName?: string;
  /** Debug tint: cached images green, live particles red. */
  readonly cacheDebug?: boolean;
  setCacheDebug?(on: boolean): void;
  setDocument(doc: PDDocument): void;
  /** Mark objects changed. Strokes re-bake; curve/look/asset changes refresh LUTs and sprites. */
  invalidate(ids: Iterable<Id> | 'all', structural?: boolean): void;
  /**
   * Keep these strokes' bakes through invalidations (a rigid manipulator drag changes only the
   * model matrix). null releases the hold and re-bakes the held strokes once.
   */
  holdBakes?(ids: Iterable<Id> | null): void;
  renderFrame(time: number, opts?: RenderOptions): FrameStats;
  /**
   * Render offscreen and read the picture back as tight RGBA8 rows (row padding handled). For tests,
   * pixel hashes and simple exports. `final` defaults to true.
   */
  renderToPixels(time: number, width: number, height: number, opts?: RenderOptions): Promise<Uint8Array>;
  readonly live: LiveStrokeApi;
  /**
   * Stroke id under a canvas pixel in the last rendered frame. Strokes shown by a clip (and a render clip's
   * image) answer with the clip's id (a clip of the drawn comp: core/lookup finds it as collection 'clips'),
   * never with an inner stroke id the open comp does not have. pickAt tells the two apart.
   */
  pickStroke(px: number, py: number, tolerancePx?: number): Id | null;
  /** What is under a canvas pixel: a stroke, or a clip (with the comp layer, the comp it shows, the stroke hit). */
  pickAt(px: number, py: number, tolerancePx?: number): PickHit | null;
  /** Canvas-px outlines (strokeOutline format) of everything a clip drew in the last frame (render clips: the card). */
  clipOutlines(clipId: Id): Float32Array[];
  /** Canvas-px polyline [x, y, halfWidthPx]* of a stroke in the last rendered frame. */
  strokeOutline(id: Id): Float32Array | null;
  /** Camera and matrices of the last rendered frame. */
  readonly lastFrame: { scene: EvaluatedScene; vp: ViewProjection; size: FrameSize } | null;
  readonly stats: FrameStats;
  /** Bakes seen in the last canvas frame and whether their images are valid. */
  bakeStatus(): BakeStatus[];
  /** Re-render these bakes (or all) on the next frame even if the view is not idle. */
  requestBake(ids?: Id[]): void;
  /** Called when something async (sprite load, idle bake, level-of-detail release) needs a redraw. */
  onNeedsRedraw?: () => void;
  destroy(): void;
}

export type PickHit =
  | { kind: 'stroke'; id: Id }
  /** `id` = clipId; `strokeId` = the instance stroke hit (`<inner id>~c<clip>...`), absent for a render clip's image. */
  | { kind: 'clip'; id: Id; clipId: Id; layerId: Id; compId: Id; strokeId?: Id };

export { EngineUnavailableError } from './gpu/device';

export async function createEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  const gpu = await requestGpu();
  const e = new WebGpuEngine(canvas, gpu.device, gpu.format, gpu.float32Blendable);
  e.adapterName = gpu.adapterName;
  if (gpu.timestampQuery) e.gpuTimer = new GpuTimer(gpu.device);
  return e;
}

/** Keep an engine in sync with a DocStore. Returns unsubscribe. */
export function connectEngineToStore(engine: Engine, store: DocStore): () => void {
  engine.setDocument(store.doc);
  return store.subscribe((c) => {
    if (c.reset) engine.setDocument(store.doc);
    else engine.invalidate(c.ids, c.structural);
  });
}

const FRAME_UNIFORM_BYTES = 176;

/** Engine currently owning each canvas context (see destroy()). */
const canvasOwners = new WeakMap<HTMLCanvasElement, object>();

/** A live (pen) stroke: incremental samples in their own arena range (bake/live.ts). */
interface LiveState {
  builder: LiveStrokeBuilder;
  params: LiveStrokeParams;
  offset: number;
  capacity: number;
  /** First sample not yet written to the arena. */
  uploadedFrom: number;
  /** Non-zero once held after pen-up (LiveStrokeApi.hold). */
  handle: number;
  /** Stand-in stroke for modifiers and the parameter block (depth of field). */
  stub?: Stroke;
}

function liveStrokeStub(p: LiveStrokeParams): Stroke {
  return { id: '__live__', kind: 'ink', surface: p.surfaceId, look: p.lookId, color: [...p.color] as RGBA, seed: p.seed, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {} };
}
const LAYER_FORMAT: GPUTextureFormat = 'rgba16float';
/** The view counts as moving this long after the last interaction (camera, manipulator, edit, pen, frame change). */
const MOTION_MS = 220;

interface FrameUniformExtra {
  passSeed: number;
  alphaScale: number;
  dotScale: number;
  dotAlpha: number;
  /** Debug tint of live particles (image cache debug view). */
  debugTint?: number;
  proj?: Float32Array;
}

interface BakeDraw {
  img: BakeImage;
  m: Float32Array;
}

type Background = { view2d: mat4; color: readonly number[] };

/** Everything one prepared picture needs: items in draw order, groups per layer, picking data. */
interface Content {
  scene: EvaluatedScene;
  vp: ViewProjection;
  size: FrameSize;
  byType: Map<string, StyleItem[]>;
  byLayer: Map<number, DrawGroup[]>;
  pick: PickCandidate[];
  eraseLayers: Set<number>;
  bakeDraws: Map<number, BakeDraw[]>;
  /** Image cache draws placed in the draw order: draw group index -> image (see IMAGE_GROUP). */
  imageGroups?: Map<number, ImageDraw>;
  bakedStrokes: number;
}

/** Feedback layers of the frame being rendered (engine feedbackFrame). */
interface FeedbackFrame {
  frame: number;
  /** Layers whose step this frame starts a new trail (no history). */
  reset: Set<number>;
  layers: Map<number, { key: string; s: FeedbackSettings }>;
}

interface ContentOptions {
  /** Dot count multiplier (level of detail x final quality). */
  lod: number;
  live: boolean;
  /** Strokes drawn from bakes (skipped, still pickable). */
  exclude?: Set<Id>;
  /** Only these strokes (bake renders). */
  only?: Set<Id>;
  /** Image cache: strokes drawn from cached images; the first stroke of a run carries the image. */
  cached?: Map<Id, ImageDraw | null>;
  /** Render clip images by layer (resolveClipImages), placed before their `before` stroke or at the layer's end. */
  clipDraws?: ClipDraws;
}

/** A render clip's image in a frame: draw, place in the draw order and pick quad. */
interface ClipDraw {
  draw: ImageDraw;
  before: Id | null;
  pick: PickCandidate;
}
type ClipDraws = Map<number, ClipDraw[]>;

interface BakeCamera {
  vp: ViewProjection;
  size: FrameSize;
  camera: CameraState;
  extent?: number;
  card?: Float32Array;
}

class WebGpuEngine implements Engine {
  private doc: PDDocument | null = null;
  private context: GPUCanvasContext;
  private cache = new BakeCache();
  private luts = new LutAtlas();
  private sprites: SpriteAtlas;
  private ribbonTex: RibbonTextures;
  private background: BackgroundPass;
  private compositor: Compositor;
  private pool: TargetPool;
  private frameUniform: GPUBuffer;
  private sampleBuffer: GrowableBuffer;
  private lutBuffer: GrowableBuffer;
  /** Per-stroke parameter blocks (group 0 binding 5), see reveal/params.ts. */
  // simple mode (core/simpleMode.ts): dynamic parameter extensions get no slot
  private strokeParams = Object.assign(new StrokeParamTable(), { isSimple: () => isSimpleMode(this.doc?.settings) });
  private strokeParamBuffer: GrowableBuffer;
  private frameLayout: GPUBindGroupLayout;
  private frameBindGroup: GPUBindGroup | null = null;
  private renderers = new Map<string, StyleRenderer>();
  private warnedStyles = new Set<string>();
  private liveHandles = 0;
  private liveState: LiveState | null = null;
  /** Pen-up strokes waiting for their fit to commit (still drawn, see LiveStrokeApi.hold). */
  private liveHeld: LiveState[] = [];
  private pickCands: PickCandidate[] = [];
  private needsLutRebuild = true;
  /** Onion skin ghost cache; epoch bumps when looks/curves/nodes/settings change (ghosts re-render). */
  private onion: OnionGhosts;
  /** Imported meshes (engine/meshdraw): display pass, blocker depth for this frame, file-render flag. */
  private meshDraw: MeshDrawPass | null = null;
  private meshFinal = false;
  private blockDepth: GPUTextureView | null = null;
  private onionEpoch = 0;
  /** Bumps on every invalidate (progressive accumulation restarts). */
  private contentEpoch = 0;
  private bakeImages: BakeImages;
  /** Render clip images (resolveClipImages): LRU by content key, apart from bake images (resolveBakes retains those by record). */
  private clipImages: BakeImages;
  /** Comp views for clip expansion, rebuilt when the content changes (evalScene). */
  private compViews: { epoch: number; root: PDDocument | null; views: Map<Id, PDDocument> } = { epoch: -1, root: null, views: new Map() };
  /** Document drawn this frame (RenderOptions.document, else the engine's). */
  private frameDoc: PDDocument | null = null;
  private bakeStates: BakeStatus[] = [];
  private forcedBakes = new Set<Id>();
  private forceAllBakes = false;
  private autoBakes = new Map<string, Id[]>();
  /** An automatic bake has strokes waiting to be folded in (redraw when the view becomes idle). */
  private autoPending = false;
  private lastMotion = -1e9;
  private lastActivity = 0;
  /** Last interaction of any kind (edit, pen sample, frame change); drives the fast viewport. */
  private lastInteract = -1e9;
  /** Last time the canvas frame changed (playing, scrubbing). */
  private lastFrameChange = -1e9;
  /** Fast viewport: automatic detail level (half-stops below full) and the last measured canvas frame. */
  private detail: DetailState = { k: 0 };
  private frameSample: (FrameSample & { used: boolean }) | null = null;
  private lastCam = { key: '', frame: NaN };
  /** Automatic image cache (tilecache/). */
  private images: ImageStore;
  private hot = new HotTracker(400);
  private dataHashes = new Map<Id, { v: number; h: string }>();
  /** Bumps when GPU-side resources change the picture without a document change (sprites, textures loaded). */
  private gpuEpoch = 0;
  cacheDebug = false;
  private redrawTimer: ReturnType<typeof setTimeout> | null = null;
  private progressive: { key: string; done: number; accs: Map<number, GPUTexture>; w: number; h: number } | null = null;
  private gpuMs = 0;
  readonly features: { float32Blendable: boolean };
  adapterName = 'unknown GPU';
  /** GPU timestamp timer (device has 'timestamp-query'); brackets every canvas frame. */
  gpuTimer: GpuTimer | null = null;
  lastFrame: Engine['lastFrame'] = null;
  stats: FrameStats = { strokes: 0, dots: 0, segments: 0, bakes: 0, cpuMs: 0 };
  onNeedsRedraw?: () => void;
  readonly live: LiveStrokeApi;

  constructor(readonly canvas: HTMLCanvasElement, readonly device: GPUDevice, readonly format: GPUTextureFormat, float32Blendable = false) {
    this.features = { float32Blendable };
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('Could not get a WebGPU canvas context');
    this.context = ctx;
    this.context.configure({ device, format, alphaMode: 'premultiplied' });
    canvasOwners.set(canvas, this);
    device.addEventListener('uncapturederror', (e) => console.error('[engine] WebGPU error:', (e as GPUUncapturedErrorEvent).error.message));
    void device.lost.then((info) => info.reason !== 'destroyed' && console.error('[engine] device lost:', info.message));

    this.sprites = new SpriteAtlas(device);
    this.sprites.onLoaded = () => {
      this.gpuEpoch++;
      this.onNeedsRedraw?.();
    };
    this.ribbonTex = new RibbonTextures(device);
    this.ribbonTex.onLoaded = () => {
      this.gpuEpoch++;
      this.onNeedsRedraw?.();
    };
    this.background = new BackgroundPass(device, format);
    this.compositor = new Compositor(device);
    this.pool = new TargetPool(device);
    this.bakeImages = new BakeImages(device);
    this.clipImages = new BakeImages(device, 512 * 1024 * 1024);
    this.images = new ImageStore(device, format);
    this.onion = new OnionGhosts(device, format);
    this.frameUniform = device.createBuffer({ label: 'frame', size: FRAME_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampleBuffer = new GrowableBuffer(device, 'samples', this.cache.arena.cpu.byteLength);
    this.lutBuffer = new GrowableBuffer(device, 'luts', 256 * 4 * 16);
    this.strokeParamBuffer = new GrowableBuffer(device, 'stroke params', this.strokeParams.data.byteLength);
    const vfc = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
    this.frameLayout = device.createBindGroupLayout({
      label: 'frame group 0',
      entries: [
        { binding: 0, visibility: vfc, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: vfc, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 5, visibility: vfc, buffer: { type: 'read-only-storage' } },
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
      shadersReady: () => {
        this.invalidate('all');
        this.onNeedsRedraw?.();
      },
      lutIndex: (id) => this.luts.lookup(id),
      lutValueIndex: (id) => this.luts.valueLookup(id),
      spriteLayer: (ref) => this.sprites.layer(ref),
      ribbonTexture: (ref) => this.ribbonTex.lookup(ref),
      ribbonTextures: () => ({ view: this.ribbonTex.view, linear: this.ribbonTex.linear, nearest: this.ribbonTex.nearest }),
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
    this.contentEpoch++;
    this.autoBakes.clear();
  }

  private bakeHold: Set<Id> | null = null;
  holdBakes(ids: Iterable<Id> | null) {
    const prev = this.bakeHold;
    this.bakeHold = ids ? new Set(ids) : null;
    if (prev) this.cache.invalidate([...prev].filter((id) => !this.bakeHold?.has(id)));
    this.contentEpoch++;
  }

  invalidate(ids: Iterable<Id> | 'all', structural = false) {
    this.contentEpoch++;
    this.lastActivity = performance.now();
    if (ids === 'all') {
      this.cache.invalidateAll();
      this.needsLutRebuild = true;
      this.onionEpoch++;
      return;
    }
    const list = [...ids];
    // image cache: strokes a command touched draw live until they settle
    this.hot.mark(list.filter((id) => this.doc?.strokes.some((s) => s.id === id)), performance.now());
    const hold = this.bakeHold;
    this.cache.invalidate(hold ? list.filter((id) => !hold.has(id)) : list);
    const doc = this.doc;
    if (!doc) return;
    if (list.some((id) => id === 'settings' || [doc.looks, doc.curves, doc.nodes, doc.assets].some((c) => c.some((o) => o.id === id)))) this.onionEpoch++;
    // a manipulator moving strokes or nodes: interactive level of detail (not for structural edits)
    // (a Look slider too: its strokes draw live at level of detail while it moves, image cache keeps the rest)
    if (!structural && list.length && list.length < 2000 && list.some((id) => doc.nodes.some((n) => n.id === id) || doc.strokes.some((s) => s.id === id) || doc.looks.some((l) => l.id === id))) {
      this.lastMotion = performance.now();
    }
    // any other edit in place (a settings or force slider, a key): an interaction for the fast viewport
    if (!structural && list.length) this.lastInteract = performance.now();
    if (structural) {
      this.cache.retain(new Set(doc.strokes.map((s) => s.id)), true);
      this.needsLutRebuild = true;
    } else if (list.some((id) => doc.curves.some((c) => c.id === id))) {
      this.needsLutRebuild = true;
    }
  }

  renderFrame(time: number, opts: RenderOptions = {}): FrameStats {
    const t0 = performance.now();
    const doc = opts.document ?? this.doc;
    this.frameDoc = doc;
    const width = opts.target?.width ?? this.canvas.width;
    const height = opts.target?.height ?? this.canvas.height;
    if (!doc || width < 1 || height < 1) return this.stats;
    const isCanvas = !opts.target;
    this.quality = { densityScale: Math.max(0.01, opts.densityScale ?? 1), tessellation: Math.max(0.01, opts.tessellation ?? 1) };
    const final = opts.final === true;
    this.meshFinal = final;
    const settingsRec = (s: EvaluatedScene) => s.settings as unknown as Record<string, unknown>;
    const timed = isCanvas && this.gpuTimer ? this.gpuTimer.begin() : false;

    // 1 evaluate
    this.lookCamera = opts.cameraId;
    const scene = this.evalScene(doc, time);
    const view = opts.view ?? identityView();
    const fv = frameView(scene, width, height, view, opts.camera);

    if (this.needsLutRebuild) {
      this.luts.rebuild(doc);
      this.needsLutRebuild = false;
    }
    this.sprites.sync(doc.assets);
    this.ribbonTex.sync(doc.assets);
    this.bakeImages.frame();
    this.clipImages.frame();
    this.cache.frame();

    // interactive level of detail: the canvas camera changed on the same frame = navigation
    const now = performance.now();
    if (isCanvas) {
      // playing or scrubbing: the frame changed since the last canvas frame
      if (this.lastCam.frame !== scene.frame && !Number.isNaN(this.lastCam.frame)) this.lastInteract = this.lastFrameChange = now;
      const camKey = Array.from(fv.vp.viewProj as Float32Array, (x) => x.toPrecision(6)).join(',');
      if (camKey !== this.lastCam.key) {
        if (this.lastCam.frame === scene.frame) {
          this.lastMotion = now;
          this.lastViewMotion = now;
          this.lastActivity = now;
        }
        this.lastCam = { key: camKey, frame: scene.frame };
      } else this.lastCam.frame = scene.frame;
    }
    // fast viewport (fastView.ts): fewer dots while interacting, or always in draft mode
    const fastWhen = String(readParam(settingsRec(scene), 'settings', 'render.fastWhen') ?? 'interacting') as FastWhen;
    const fastFps = Number(readParam(settingsRec(scene), 'settings', 'render.fastFps') ?? 24);
    const lodSetting = Math.min(1, Math.max(0.01, Number(readParam(settingsRec(scene), 'settings', 'render.lod') ?? 0.3)));
    const lastFast = fastWhen === 'interacting' || fastWhen === 'always' ? Math.max(this.lastMotion, this.lastInteract) : this.lastMotion;
    const moving = isCanvas && !final && fastWhen !== 'off' && now - lastFast < MOTION_MS;
    const autoLod = opts.lod === undefined && opts.passSeed === undefined;
    /** Detail at rest: draft mode keeps the reduced dot count when nothing moves. */
    const restLod = isCanvas && !final && autoLod && fastWhen === 'always' ? lodSetting : 1;
    let lod = restLod;
    if (final || opts.lod === false) lod = 1;
    else if (typeof opts.lod === 'number') lod = Math.min(1, Math.max(0.01, opts.lod));
    else if (moving) {
      if (fastFps > 0) {
        const s = this.frameSample;
        if (s && !s.used) {
          s.used = true;
          this.detail = stepDetail(this.detail, s, 1000 / fastFps);
        }
        lod = Math.min(restLod, detailOf(this.detail.k));
      } else lod = lodSetting;
    }
    if (moving) this.scheduleRedraw(lastFast + MOTION_MS + 10 - now);
    // Final quality (settings.render.quality) and the render panel's density x: more dots at the same ink
    // (dot alpha / densityScale in writeFrameUniform), so a render is a finer version of the same picture
    const quality = final ? Math.max(0.01, Number(readParam(settingsRec(scene), 'settings', 'render.quality') ?? 1)) : 1;
    this.quality.densityScale *= quality;

    // onion skin ghosts: rendered (or reused) into their own textures before the main frame
    if (!final) this.renderOnion(doc, scene, fv, opts, width, height);
    else this.onion.clear();

    // accumulation: final renders use the project passes; the canvas only in progressive mode
    // simple mode (core/simpleMode.ts): one pass, no motion blur, no progressive viewport, even when asked
    const acc = readAccumulation(scene.settings, scene.simple ? { ...opts.accumulation, passes: 1, viewport: false, spreadShutter: false } : opts.accumulation);
    const explicitPasses = opts.accumulation?.passes !== undefined;
    const passes = explicitPasses ? acc.passes : final && opts.passSeed === undefined ? acc.passes : 1;
    // never while the pen draws: the passes would mix older states of the growing live stroke
    const progressive = isCanvas && !final && !moving && acc.viewport && viewportPasses(acc) > 1 && opts.passSeed === undefined && !this.liveState && !this.liveHeld.length;

    // bakes: valid images replace their strokes (picking still uses the strokes)
    // mesh blockers: strokes depth-test against the blockers, so no cached images / bakes this frame
    const blockers = blockersIn(scene).length > 0;
    this.imageCacheOn = isCanvas && !final && opts.imageCache !== false && !blockers;
    this.cache.bakesThisFrame = 0;
    const useBakes = !blockers && (opts.useBakes ?? (final ? readParam<boolean>(settingsRec(scene), 'settings', 'render.useBakes') === true : isCanvas));
    const bakeRes = useBakes ? this.resolveBakes(doc, scene, fv, view, isCanvas) : { exclude: new Set<Id>(), draws: new Map<number, BakeDraw[]>() };

    // render clips (engine/comps): inner comps rendered to images before this frame's content is prepared
    const clipMode: ClipImageMode = { final, sub: false, lod };
    const clipDraws = scene.clipRenders?.length ? this.resolveClipImages(scene, fv.vp, fv.size, clipMode) : undefined;

    // automatic image cache: unchanged strokes from cached images, changing ones live (tilecache/)
    // motion blur in the viewport: each progressive pass is evaluated at its own sub-frame time, so the
    // content cannot come from images cached at the frame time
    const shutterBlur = acc.spreadShutter && acc.shutter > 0;
    const useCache = !blockers && isCanvas && !final && opts.imageCache !== false && opts.passSeed === undefined && (passes === 1 || (progressive && !shutterBlur));
    const cached = useCache ? this.resolveImageCache(doc, scene, fv, view, opts.camera, now - this.lastViewMotion < MOTION_MS, bakeRes.exclude, progressive ? viewportPasses(acc) : 1, restLod, moving && now - this.lastFrameChange < MOTION_MS, clipDraws) : undefined;
    if (!useCache && isCanvas) this.cacheStats = undefined;

    // feedback trails: step the layers' history up to the previous frame (before the main content is prepared)
    this.fb = this.feedbackFrame(doc, scene, view, opts.camera, width, height, isCanvas, final);

    // 2 bake curves, 3 modifiers, items in draw order
    const content = this.buildContent(doc, scene, fv.vp, fv.size, fv.camera, { lod, live: !final && !opts.document, exclude: bakeRes.exclude, cached, clipDraws });
    content.bakeDraws = bakeRes.draws;
    this.pickCands = content.pick;
    // depth output pass (engine/depthfx/depthImage.ts): linear depth of this frame's strokes
    if (opts.depthImage) opts.depthImage(depthImageFromCandidates(content.pick, fv.vp, fv.size));
    if (opts.aux) renderAuxPasses(this.device, doc, scene, content.pick, fv.vp, fv.size, opts.aux);

    const canvasTex = opts.target ? null : this.currentTexture();
    if (!opts.target && !canvasTex) return this.stats;
    const outView = opts.target?.view ?? canvasTex!.createView();
    const clear = opts.clearColor ?? [0.16, 0.16, 0.18, 1];
    const showOnion = isCanvas && !final;
    const bg: Background = { view2d: viewMatrix2D(view, fv.size), color: scene.settings.background };
    this.blockDepth = blockers ? this.meshes().blockerDepth(width, height, scene, fv.vp) : null;

    let passesDrawn = 1;
    if (progressive) {
      const rebuildAt = (t: number) => {
        const s2 = this.evalScene(doc, t);
        const f2 = frameView(s2, width, height, view, opts.camera);
        const cd2 = s2.clipRenders?.length ? this.resolveClipImages(s2, f2.vp, f2.size, { final, sub: true, lod: 1 }) : undefined;
        const c2 = this.buildContent(doc, s2, f2.vp, f2.size, f2.camera, { lod: 1, live: false, exclude: bakeRes.exclude, clipDraws: cd2 });
        c2.bakeDraws = content.bakeDraws;
        return c2;
      };
      passesDrawn = this.renderProgressive(doc, content, acc, time, outView, clear, bg, showOnion, view, shutterBlur ? rebuildAt : undefined);
    } else {
      this.progressive = this.disposeProgressive();
      if (passes > 1) {
        const rebuild = (t: number) => {
          const s = this.evalScene(doc, t);
          const f = frameView(s, width, height, view, opts.camera);
          const cd = s.clipRenders?.length ? this.resolveClipImages(s, f.vp, f.size, { final, sub: true, lod }) : undefined;
          const c = this.buildContent(doc, s, f.vp, f.size, f.camera, { lod, live: false, exclude: bakeRes.exclude, clipDraws: cd });
          c.bakeDraws = content.bakeDraws;
          return c;
        };
        this.renderAccumulated(doc, content, acc, passes, time, outView, clear, bg, showOnion, rebuild, lod);
        passesDrawn = passes;
      } else {
        this.prepareContent(doc, content, time);
        this.writeFrameUniform(fv.vp, fv.size, scene, { passSeed: opts.passSeed ?? 0, alphaScale: 1, dotScale: 1, dotAlpha: 1 / lod, debugTint: useCache && this.cacheDebug ? 1 : 0 });
        const encoder = this.device.createCommandEncoder({ label: 'frame' });
        this.encodeCompute(encoder);
        this.drawLayers(encoder, content, outView, this.format, clear, bg, showOnion, null);
        this.submit(encoder);
      }
    }
    this.pool.releaseAll();
    this.blockDepth = null;
    this.fb = null;
    this.frameDoc = null;
    if (timed) this.gpuTimer!.end();

    let dots = 0, segments = 0, fill = 0;
    for (const def of renderStyles.all()) {
      const r = this.renderers.get(def.id);
      if (!r) continue;
      if ((def.kind ?? (def.id === 'particles' ? 'dots' : 'segments')) === 'dots') dots += r.instanceCount();
      else segments += r.instanceCount();
      fill += r.fillEstimate?.() ?? 0;
    }
    this.lastFrame = { scene, vp: fv.vp, size: fv.size };
    if (isCanvas && !final && autoLod && !(useCache && this.cacheStats?.rendered)) {
      // frame cost for the automatic detail: start of this frame to the GPU finishing it
      // (not a frame that also rendered cache images: that cost does not come back)
      void this.device.queue.onSubmittedWorkDone().then(() => (this.frameSample = { ms: performance.now() - t0, lod, t: t0, used: false }));
    }
    this.stats = {
      strokes: scene.strokes.length, dots, segments, bakes: this.cache.bakesThisFrame, cpuMs: performance.now() - t0,
      passes: passesDrawn, fillPx: fill, overdraw: fill / Math.max(1, width * height), gpuMs: this.gpuTimer?.ms || this.gpuMs, lod, bakedStrokes: content.bakedStrokes, cache: useCache ? this.cacheStats : undefined,
    };
    return this.stats;
  }

  async renderToPixels(time: number, width: number, height: number, opts: RenderOptions = {}): Promise<Uint8Array> {
    const tex = this.device.createTexture({
      label: 'offscreen',
      size: { width, height },
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING,
    });
    try {
      this.renderFrame(time, { final: true, ghosts: false, ...opts, target: { view: tex.createView(), width, height } });
      return await readTextureRGBA8(this.device, tex, width, height);
    } finally {
      tex.destroy();
    }
  }

  // ---------------------------------------------------------------------------------------------
  // content: items in global draw order (stroke order, Look stack order, copies), groups per layer

  /** Look resolution: stroke, then its group (and parents), then layer, then the project default; plus per-stroke overrides. */
  private resolveLook(doc: PDDocument, scene: EvaluatedScene, es: EvaluatedStroke): Look | undefined {
    // clip instances (engine/comps): the inner stroke's Look in its own comp (its groups, layer, keyed Looks)
    for (let c = clipSourceOf(es.stroke), guard = 0; c && guard < 64; c = clipSourceOf(es.stroke), guard++) {
      doc = c.ctx.doc;
      scene = c.ctx.scene;
      es = c.es;
    }
    return resolveStrokeLook(doc, scene, es);
  }

  /**
   * Parameter block of a clip instance: the source stroke's draw-on / dashes at the inner time, extensions
   * from the stroke their scope names (comps/instances.ts extensionSource). `copy`: a symmetry copy's own.
   */
  private instanceParams(es: EvaluatedStroke, ctx: ModifierContext, length: number, copy?: CopyMatrix): number {
    const chain = instanceChain(es, ctx);
    const sctx = chain.ctx;
    const src = chain.source.stroke;
    const seconds = sctx.time / Math.max(1, sctx.scene.settings.fps);
    return this.strokeParams.add(copy ? copyParamStroke(src, copy, sctx.doc, sctx.time) : src, length, seconds, extensionSource(chain));
  }

  private buildContent(doc: PDDocument, scene: EvaluatedScene, vp: ViewProjection, size: FrameSize, camera: CameraState, o: ContentOptions): Content {
    const time = scene.time;
    const ctx = { doc, scene, time, frame: scene.frame };
    const ordered: OrderedItem[] = [];
    const pick: PickCandidate[] = [];
    let bakedStrokes = 0;
    this.strokeParams.begin();
    const seconds = time / Math.max(1, scene.settings.fps);
    const strokes = o.only ? scene.strokes.filter((es) => o.only!.has(es.stroke.id)) : scene.strokes;
    // render clip images: before their stroke, the rest at their layer's end (groupsByLayer keeps per-layer order)
    let clipBefore: Map<Id, [number, ClipDraw][]> | undefined;
    const clipEnd: [number, ClipDraw][] = [];
    if (o.clipDraws) {
      for (const [li, list] of o.clipDraws) {
        for (const d of list) {
          if (!d.before) clipEnd.push([li, d]);
          else {
            let l = (clipBefore ??= new Map()).get(d.before);
            if (!l) clipBefore.set(d.before, (l = []));
            l.push([li, d]);
          }
        }
      }
    }
    // draw order: per-layer stroke order, or back-to-front for layers set to sort by depth (scene/depth.ts)
    const list = orderStrokesForView(strokes, camera, (es) => {
      const b = this.cache.get(es, ctx).baked;
      const off = Math.floor(b.count / 2) * SAMPLE_FLOATS;
      return [b.data[off], b.data[off + 1], b.data[off + 2]];
    });
    for (const es of list) {
      if (clipBefore) {
        const ds = clipBefore.get(es.stroke.id);
        if (ds) {
          for (const [li, d] of ds) {
            ordered.push(imageMarker(li, d.draw));
            pick.push(d.pick);
          }
          clipBefore.delete(es.stroke.id);
        }
      }
      const entry = this.cache.get(es, ctx);
      const models = entry.baked.copies.length
        ? [es.model, ...entry.baked.copies.map((c) => mat4.multiply(mat4.create(), es.model, c as mat4))]
        : [es.model];
      // copies pick as their source stroke (clicking a symmetry copy selects the original);
      // echo copies (modifiers/echo.mod.ts) pick as their source stroke too; clip instances (engine/comps)
      // pick as their clip
      const clip = clipSourceOf(es.stroke);
      const pickId = clip ? clip.clipId : ((es.stroke.__echo as { source?: Id } | undefined)?.source ?? es.stroke.id);
      // fills (core/fill.ts) pick by area and outline their contours
      const fillRings = isFill(es.stroke) ? ((entry.baked as BakedFill).rings ?? []) : undefined;
      const pickCount = fillRings ? fillTriangleSamples(entry.baked.data, entry.baked.count) : entry.baked.count;
      const pickClip = clip ? clipPick(clip, es.stroke.id) : undefined;
      for (const model of models) pick.push({ id: pickId, data: entry.baked.data, count: pickCount, model, area: !!fillRings, rings: fillRings, clip: pickClip });
      if (o.cached?.has(es.stroke.id)) {
        // image cache: the run's image goes in the draw order at its first stroke
        bakedStrokes++;
        const draw = o.cached.get(es.stroke.id);
        if (draw) ordered.push(imageMarker(es.layerIndex, draw));
        continue;
      }
      if (o.exclude?.has(es.stroke.id)) {
        bakedStrokes++;
        continue;
      }
      const paramSlot = clip ? this.instanceParams(es, ctx, entry.baked.length) : this.strokeParams.add(es.stroke, entry.baked.length, seconds);
      const look = this.resolveLook(doc, scene, es);
      if (!look) continue;
      const slots: number[] = [];
      const seeds: number[] = [];
      for (let ci = 0; ci < models.length; ci++) {
        // per-copy variation (symmetry): own grain seed and draw-on delay / fade per copy when asked
        const copy = ci > 0 ? (entry.baked.copies[ci - 1] as CopyMatrix) : undefined;
        seeds.push((es.stroke.seed + (copy?.seedOffset ?? 0)) >>> 0);
        // the copy's own draw-on/fade, with the source stroke's extension data (forces, depth of field)
        if (!copyNeedsParams(copy)) slots.push(paramSlot);
        else slots.push(clip ? this.instanceParams(es, ctx, entry.baked.length, copy) : this.strokeParams.add(copyParamStroke(es.stroke, copy!, doc, time), entry.baked.length, seconds, es.stroke));
      }
      this.pushLookItems(ordered, look, models, slots, seeds, es, entry, o);
    }
    if (clipBefore) for (const ds of clipBefore.values()) clipEnd.push(...ds);
    for (const [li, d] of clipEnd) {
      ordered.push(imageMarker(li, d.draw));
      pick.push(d.pick);
    }
    if (o.live) this.addLiveItems(ordered, scene, o);
    const groups = assignDrawGroups(ordered);
    const eraseLayers = new Set<number>();
    for (const g of groups) if (g.blend === 'erase') eraseLayers.add(g.layerIndex);
    let imageGroups: Map<number, ImageDraw> | undefined;
    for (const x of ordered) if (x.type === IMAGE_GROUP) (imageGroups ??= new Map()).set(x.item.group!, (x.item as ImageMarkerItem).imageDraw);
    return { scene, vp, size, byType: itemsByType(ordered), byLayer: groupsByLayer(groups), pick, eraseLayers, bakeDraws: new Map(), bakedStrokes, imageGroups };
  }

  /** Per stroke: each style of the Look (stack order), each over all copies. */
  private pushLookItems(
    out: OrderedItem[], look: Look, models: mat4[], slots: number[], seeds: number[], es: EvaluatedStroke, entry: BakeEntry, o: ContentOptions,
  ) {
    const L = look as unknown as Record<string, unknown>;
    const accOff = readParam<boolean>(L, 'look', 'accumulation.enabled') === false || es.layer.accumulate === false;
    const lookSeed = Number(readParam(L, 'look', 'accumulation.seed') ?? 0) >>> 0;
    // strokes drawn with the brush keep the live stroke's dot spacing, so pen-up does not re-lay out dots
    const dotWidth = Number(es.stroke.dotWidth);
    // dotWidth is in surface units; on a surface whose units differ from brush units by k (a scaled model, a
    // nearer or farther page in screen-width mode) the spacing scales by k squared, so the stroke gets the
    // dots the same brush would lay on the home plane
    const k = Number(es.stroke.unitScale) > 0 ? Number(es.stroke.unitScale) : 1;
    const dotSpacing = dotWidth > 0 ? liveDotSpacingFor(look, dotWidth) * k * k : undefined;
    // fills draw only fill styles (a default solid one when their Look has none); strokes never draw fill styles
    const fill = isFill(es.stroke);
    const styles = fill ? fillStylesOf(look) : look.styles;
    for (const style of styles) {
      if (fill !== (style.type === FILL_STYLE) || !this.styleUsable(style)) continue;
      const blend = blendName(readParam<string>(style, `style:${style.type}`, 'blend'));
      for (let ci = 0; ci < models.length; ci++) {
        out.push({
          type: style.type,
          blend,
          item: {
            strokeId: es.stroke.id,
            seed: lookSeed ? (seeds[ci] ^ hashInts(lookSeed)) >>> 0 : seeds[ci],
            layerIndex: es.layerIndex,
            sampleOffset: entry.offset,
            sampleCount: entry.baked.count,
            length: entry.baked.length,
            meanWidth: entry.baked.meanWidth,
            meanDensity: entry.baked.meanDensity,
            style,
            lookId: look.id,
            model: models[ci] as Float32Array,
            liveDotSpacing: dotSpacing,
            unitScale: k,
            paramSlot: slots[ci],
            flags: accOff ? REC_FLAG_NO_PASS_SEED : 0,
            lodScale: o.lod,
            bakedData: entry.baked.data,
            bakeVersion: entry.version,
            stroke: es.stroke,
          },
        });
      }
    }
  }

  private styleUsable(style: LookStyle): boolean {
    if (readParam<boolean>(style, `style:${style.type}`, 'enabled') === false) return false;
    if (this.renderers.has(style.type)) return true;
    // sound styles (core/sound) are heard, not drawn: no renderer and no warning
    if (isSoundStyle(style)) return false;
    if (!this.warnedStyles.has(style.type)) {
      this.warnedStyles.add(style.type);
      console.warn(`[engine] no renderer registered for style "${style.type}"`);
    }
    return false;
  }

  private addLiveItems(out: OrderedItem[], scene: EvaluatedScene, o: ContentOptions) {
    // held pen-up strokes first (drawn in pen order), then the stroke under the pen
    for (const live of this.liveHeld) this.addLiveState(out, scene, o, live);
    if (this.liveState) this.addLiveState(out, scene, o, this.liveState);
  }

  private addLiveState(out: OrderedItem[], scene: EvaluatedScene, o: ContentOptions, live: LiveState) {
    if (live.builder.count < 1 || !this.doc) return;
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
    const model = (scene.worldMatrices.get(live.params.surfaceId) as mat4 | undefined) ?? mat4.create();
    // the live stroke gets the committed stroke's depth shading (fog, depth colour) and per-dot modifiers
    // (depth of field) through a stand-in stroke (modifiers/depthfx.mod.ts)
    const mctx = { doc: this.doc, scene, time: scene.time, frame: scene.frame };
    const stub = (live.stub ??= liveStrokeStub(live.params));
    const shaded = scene.simple ? null : shadeLiveSamples(stub, mctx, model as ArrayLike<number>, b.data, live.uploadedFrom, needed);
    if (shaded) this.cache.arena.write(live.offset + live.uploadedFrom, shaded);
    else this.cache.arena.write(live.offset, b.data, live.uploadedFrom, needed);
    live.uploadedFrom = needed;
    for (const m of activeModifiers(scene.simple)) if (m.wgsl) m.appliesTo(stub, mctx);
    const paramSlot = this.strokeParams.add(stub, b.length, scene.time / Math.max(1, scene.settings.fps));

    let width = 0;
    for (let i = 0; i < needed; i++) width += b.data[i * SAMPLE_FLOATS + 3];
    const layerIndex = Math.max(0, this.doc.layers.findIndex((l) => l.id === live.params.layerId));
    const liveCopies = liveCopiesProvider ? liveCopiesProvider(scene, model, live.params) : [];
    const liveModels = [model, ...liveCopies.map((c) => mat4.multiply(mat4.create(), model, c as mat4))];
    const look = scene.looks.get(live.params.lookId) ?? scene.looks.get(this.doc.settings.defaultLook);
    if (!look) return;
    for (const style of look.styles) {
      if (!this.styleUsable(style)) continue;
      const blend = blendName(readParam<string>(style, `style:${style.type}`, 'blend'));
      for (const m of liveModels) {
        out.push({
          type: style.type,
          blend,
          item: {
            strokeId: '__live__',
            seed: live.params.seed,
            layerIndex,
            sampleOffset: live.offset,
            sampleCount: needed,
            length: b.length,
            meanWidth: width / needed,
            meanDensity: 1,
            style,
            lookId: look.id,
            model: m as Float32Array,
            liveDotSpacing: liveDotSpacingFor(look, live.params.baseWidth) * (live.params.unitScale && live.params.unitScale > 0 ? live.params.unitScale ** 2 : 1),
            unitScale: live.params.unitScale,
            paramSlot,
            lodScale: o.lod,
            bakedData: b.data,
            bakeVersion: -1,
          },
        });
      }
    }
  }

  private prepareContent(doc: PDDocument, c: Content, time: number) {
    const info: FrameInfo = { doc, scene: c.scene, time, frame: c.scene.frame, vp: c.vp, size: c.size, ...this.quality };
    for (const [type, r] of this.renderers) r.prepare(c.byType.get(type) ?? [], info);
    this.uploadShared();
  }

  private encodeCompute(encoder: GPUCommandEncoder) {
    for (const r of this.renderers.values()) r.compute?.(encoder, this.frameBindGroup!);
  }

  private meshes(): MeshDrawPass {
    return (this.meshDraw ??= new MeshDrawPass(this.device));
  }

  /** Depth attachment for stroke passes while mesh blockers are active (read-only). */
  private blockAttachment(): GPURenderPassDepthStencilAttachment | undefined {
    return this.blockDepth ? { view: this.blockDepth, depthReadOnly: true } : undefined;
  }

  /** encodeLayer into a pass that carries the blockers' depth (pipelines pick their depth variant). */
  private encodeLayerBlocked(pass: GPURenderPassEncoder, c: Content, li: number, format: GPUTextureFormat) {
    passDepth.format = this.blockDepth ? DEPTH_FORMAT : null;
    try {
      this.encodeLayer(pass, c, li, format);
    } finally {
      passDepth.format = null;
    }
  }

  /** Draw one layer's bakes and draw groups into an open pass. */
  private encodeLayer(pass: GPURenderPassEncoder, c: Content, li: number, format: GPUTextureFormat) {
    // bake and cache images are finished pictures: inside an accumulation pass they count 1 / resolveScale,
    // so the resolve gives them back exactly once (at full weight every pass made them N x too bright)
    const k = this.passImageWeight;
    for (const d of c.bakeDraws.get(li) ?? []) this.compositor.quad(pass, format, 'normal', d.img.view, d.m, [k, k, k, k]);
    for (const g of c.byLayer.get(li) ?? []) {
      if (g.type === IMAGE_GROUP) {
        const d = c.imageGroups?.get(g.index);
        if (d) this.compositor.quad(pass, format, 'normal', d.img.view, d.m, [d.tint[0] * k, d.tint[1] * k, d.tint[2] * k, d.tint[3] * k]);
        continue;
      }
      this.renderers.get(g.type)?.encodeGroup(pass, this.frameBindGroup!, g.index, format);
    }
  }

  /** Layers with something to draw, in stack order. */
  private layerList(c: Content): number[] {
    const s = new Set<number>([...c.byLayer.keys(), ...c.bakeDraws.keys()]);
    return [...s].sort((a, b) => a - b);
  }

  /** Evaluated layer fields (keyed opacity) for a layer index. */
  private layerInfo(c: Content, li: number): { opacity: number; blend: string; isolate: boolean; accumulate: boolean } {
    const es = c.scene.strokes.find((s) => s.layerIndex === li);
    // comp layers (engine/comps): the clip's opacity x the layer's (instance strokes carry it on their layer
    // copy; a render clip's layer has no strokes)
    const clip = c.scene.clips?.length ? c.scene.clips.find((x) => x.layerIndex === li) : undefined;
    const layer = (es?.layer ?? (clip ? c.scene.layers?.[li] : undefined) ?? (this.frameDoc ?? this.doc)?.layers[li]) as Record<string, unknown> | undefined;
    const opacity = clip ? clip.opacity : Math.min(1, Math.max(0, Number(layer?.opacity ?? 1)));
    const blend = blendName(layer?.blend);
    return { opacity, blend, isolate: opacity < 0.9999 || blend !== 'normal' || c.eraseLayers.has(li), accumulate: layer?.accumulate !== false };
  }

  /**
   * Background, ghosts and every layer into `outView`. `layerImages` (accumulated) replaces direct
   * drawing: each layer's image composites with its resolve scale, opacity and blend mode.
   */
  private drawLayers(
    encoder: GPUCommandEncoder, c: Content, outView: GPUTextureView, format: GPUTextureFormat, clear: RGBA | null,
    bg: Background | null, onion: boolean, layerImages: Map<number, { view: GPUTextureView; scale: number }> | null,
  ) {
    const begin = (load: boolean) =>
      encoder.beginRenderPass({
        label: 'frame',
        colorAttachments: [{
          view: outView, storeOp: 'store', loadOp: load || !clear ? 'load' : 'clear',
          clearValue: clear ? { r: clear[0], g: clear[1], b: clear[2], a: clear[3] } : undefined,
        }],
      });
    let pass = begin(false);
    if (bg) this.background.encode(pass, bg.view2d, bg.color);
    // imported meshes (engine/meshdraw): drawn over the background, under every layer
    if (meshesToDraw(c.scene, this.meshFinal).length) {
      pass.end();
      this.meshes().encode(encoder, outView, format, c.size.canvasW, c.size.canvasH, c.scene, c.vp, this.meshFinal);
      pass = begin(true);
    }
    if (onion) this.onion.encode(pass, false);
    const layers = new Set(this.layerList(c));
    if (layerImages) for (const li of layerImages.keys()) layers.add(li);
    const fb = this.fb;
    if (fb) {
      for (const li of fb.layers.keys()) layers.add(li); // a trail outlives its strokes
      this.feedbackPass!.beginSubmit();
    }
    for (const li of [...layers].sort((a, b) => a - b)) {
      const L = this.layerInfo(c, li);
      const img = layerImages?.get(li);
      const fl = fb?.layers.get(li);
      if (fl) {
        // feedback trail: the layer into its own target, then out(f) = layer OVER warp(out(f - 1)) x decay
        pass.end();
        const tex = this.pool.get(c.size.canvasW, c.size.canvasH, LAYER_FORMAT, 'layer');
        const has = !!img || c.byLayer.has(li) || c.bakeDraws.has(li);
        const lp = encoder.beginRenderPass({ label: 'feedback layer', colorAttachments: [{ view: tex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }], depthStencilAttachment: img || !has ? undefined : this.blockAttachment() });
        if (img) this.compositor.fullscreen(lp, LAYER_FORMAT, 'normal', img.view, [img.scale, img.scale, img.scale, img.scale]);
        else if (has) this.encodeLayerBlocked(lp, c, li, LAYER_FORMAT);
        lp.end();
        const out = this.feedbackPass!.step(encoder, fl.key, fb!.frame, tex, fl.s, this.feedbackWarp(fl.key, c, fl.s), fb!.reset.has(li));
        pass = begin(true);
        this.compositor.fullscreen(pass, format, L.blend, out.createView(), [L.opacity, L.opacity, L.opacity, L.opacity]);
        continue;
      }
      if (img) {
        const k = img.scale * L.opacity;
        this.compositor.fullscreen(pass, format, L.blend, img.view, [k, k, k, k]);
        continue;
      }
      if (!L.isolate && this.blockDepth) {
        // mesh blockers: this layer's strokes in a pass with the blockers' depth
        pass.end();
        const dp = encoder.beginRenderPass({ label: 'layer (blocked)', colorAttachments: [{ view: outView, loadOp: 'load', storeOp: 'store' }], depthStencilAttachment: this.blockAttachment() });
        this.encodeLayerBlocked(dp, c, li, format);
        dp.end();
        pass = begin(true);
        continue;
      }
      if (!L.isolate) {
        this.encodeLayer(pass, c, li, format);
        continue;
      }
      pass.end();
      const tex = this.pool.get(c.size.canvasW, c.size.canvasH, LAYER_FORMAT, 'layer');
      const lp = encoder.beginRenderPass({ label: 'layer', colorAttachments: [{ view: tex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }], depthStencilAttachment: this.blockAttachment() });
      this.encodeLayerBlocked(lp, c, li, LAYER_FORMAT);
      lp.end();
      pass = begin(true);
      this.compositor.fullscreen(pass, format, L.blend, tex.createView(), [L.opacity, L.opacity, L.opacity, L.opacity]);
    }
    if (onion) this.onion.encode(pass, true);
    pass.end();
  }

  // ---------------------------------------------------------------------------------------------
  // feedback trails (feedback/feedback.ts; spec "echo" > Feedback)

  /**
   * Feedback layers of this frame. Each render context (canvas / file render / other offscreen) keeps its
   * own history per layer. Playback steps one frame; any other jump, a resize, a 2D view change (canvas) or
   * a document change (file renders) restarts at the range start minus the layer's pre-roll (the canvas
   * steps at most 240 frames back) and renders the frames before this one here; drawLayers steps this frame.
   */
  private feedbackFrame(
    doc: PDDocument, scene: EvaluatedScene, view: ViewTransform, camera: CameraState | undefined,
    width: number, height: number, isCanvas: boolean, final: boolean,
  ): FeedbackFrame | null {
    const layers = new Map<number, { key: string; s: FeedbackSettings }>();
    const prefix = isCanvas ? 'canvas' : final ? 'final' : 'offscreen';
    doc.layers.forEach((layer, li) => {
      if (layer.visible === false || scene.simple) return; // simple mode: no feedback trails
      const ev = scene.strokes.find((x) => x.layerIndex === li)?.layer ?? layer;
      const fs = feedbackSettings(ev, scene.time, scene.settings.frames);
      if (fs) layers.set(li, { key: `${prefix}|${layer.id}`, s: fs });
    });
    if (!layers.size) {
      this.feedbackPass?.dropUnused(new Set()); // no trails this frame: free their targets
      return null;
    }
    const fp = (this.feedbackPass ??= new FeedbackPass(this.device, LAYER_FORMAT));
    const frame = scene.frame;
    // canvas: the 2D view (pan / zoom / rotate) moves pixels, so it is part of the history signature
    const sig = isCanvas ? `${width}x${height}|${JSON.stringify(view)}` : `${width}x${height}|${final ? this.contentEpoch : 0}`;
    const rangeStart = typeof doc.settings.rangeIn === 'number' ? doc.settings.rangeIn : 0;
    const reset = new Set<number>();
    const history = new Map<number, { li: number; key: string; s: FeedbackSettings; reset: boolean }[]>();
    for (const [li, l] of layers) {
      const plan = planFeedback(fp.lastFrame(l.key, sig, width, height), frame, rangeStart, l.s.preRoll, isCanvas ? 240 : Infinity);
      const before = plan.frames.filter((f) => f < frame);
      if (plan.reset && !before.length) reset.add(li);
      before.forEach((f, i) => {
        const list = history.get(f) ?? [];
        list.push({ li, key: l.key, s: l.s, reset: plan.reset && i === 0 });
        history.set(f, list);
      });
    }
    for (const f of [...history.keys()].sort((a, b) => a - b)) this.renderFeedbackHistory(doc, f, history.get(f)!, width, height, view, camera);
    for (const l of layers.values()) fp.setSignature(l.key, sig);
    return { frame, reset, layers };
  }

  /** Render the feedback layers at an earlier frame and step their trails (one submission). */
  private renderFeedbackHistory(
    doc: PDDocument, f: number, list: { li: number; key: string; s: FeedbackSettings; reset: boolean }[],
    width: number, height: number, view: ViewTransform, camera: CameraState | undefined,
  ) {
    const fp = this.feedbackPass!;
    const scene = this.evalScene(doc, f);
    const fv = frameView(scene, width, height, view, camera);
    const clipDraws = scene.clipRenders?.length ? this.resolveClipImages(scene, fv.vp, fv.size, { final: false, sub: true, lod: 1 }) : undefined;
    const c = this.buildContent(doc, scene, fv.vp, fv.size, fv.camera, { lod: 1, live: false, clipDraws });
    this.prepareContent(doc, c, f);
    this.writeFrameUniform(fv.vp, fv.size, scene, { passSeed: 0, alphaScale: 1, dotScale: 1, dotAlpha: 1 });
    const encoder = this.device.createCommandEncoder({ label: `feedback history ${f}` });
    this.encodeCompute(encoder);
    fp.beginSubmit();
    for (const x of list) {
      const tex = this.pool.get(fv.size.canvasW, fv.size.canvasH, LAYER_FORMAT, 'layer');
      const lp = encoder.beginRenderPass({ label: 'feedback history layer', colorAttachments: [{ view: tex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      if (c.byLayer.has(x.li) || c.bakeDraws.has(x.li)) this.encodeLayer(lp, c, x.li, LAYER_FORMAT);
      lp.end();
      fp.step(encoder, x.key, f, tex, x.s, this.feedbackWarp(x.key, c, x.s), x.reset);
    }
    this.submit(encoder);
    this.pool.releaseAll();
  }

  /** Force-projected warp grid (scene forces at the frame, projected onto the world z = 0 plane), or undefined. */
  private feedbackWarp(key: string, c: Content, s: FeedbackSettings): GPUTexture | undefined {
    const doc = this.frameDoc ?? this.doc;
    if (!s.forceWarp || !doc) return undefined;
    const prepared = prepareForces(doc, c.scene);
    if (!prepared.forces.length) return undefined;
    const GX = 32, GY = 18;
    const { unproject, project } = planeProjectors(c.vp.viewProj as Float32Array, c.vp.invViewProj as Float32Array);
    const grid = forceWarpGrid(prepared, GX, GY, s.forceWarp, unproject, project);
    const half = new Uint16Array(grid.length);
    for (let i = 0; i < grid.length; i++) half[i] = toHalf(grid[i]);
    let tex = this.fbWarp.get(key);
    if (!tex) this.fbWarp.set(key, (tex = this.device.createTexture({ label: 'feedback warp', size: [GX, GY], format: 'rg16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })));
    this.device.queue.writeTexture({ texture: tex }, half, { bytesPerRow: GX * 4 }, [GX, GY]);
    return tex;
  }

  private submit(encoder: GPUCommandEncoder) {
    const t = performance.now();
    this.device.queue.submit([encoder.finish()]);
    this.compositor.submitted();
    void this.device.queue.onSubmittedWorkDone().then(() => (this.gpuMs = performance.now() - t));
  }

  // ---------------------------------------------------------------------------------------------
  // accumulation passes (spec "Accumulation passes")

  private accFormat(): GPUTextureFormat {
    return this.features.float32Blendable ? 'rgba32float' : 'rgba16float';
  }

  /**
   * Run passes [k0, k1) of an N-pass accumulation into per-layer accumulators. Each pass renders every
   * accumulating layer into a scratch target (normal blending inside the pass), then adds it to the
   * layer's accumulator: RGBA32F additive, or RGBA16F running average acc = mix(acc, pass, 1/(k+1)).
   * Pass k uses passSeed(k), its own sub-pixel jitter and (spread shutter) its own sub-frame time.
   */
  private accumulatePasses(
    doc: PDDocument, c0: Content, acc: AccumulationSettings, N: number, k0: number, k1: number, time: number,
    accs: Map<number, GPUTexture>, rebuild: (t: number) => Content, lod: number,
  ): Content {
    const fmt = this.accFormat();
    const additive = fmt === 'rgba32float';
    const W = c0.size.canvasW, H = c0.size.canvasH;
    const projectSeed = Number(c0.scene.settings.seed ?? 0) >>> 0;
    const alphaScale = passAlphaScale(acc, N);
    let prepared: Content | null = null;
    this.passImageWeight = passImageWeight(acc, N);
    try {
      for (let k = k0; k < k1; k++) {
        const t = passTime(time, k, N, acc);
        const c = t !== time ? rebuild(t) : c0;
        if (c !== prepared) {
          this.prepareContent(doc, c, t);
          prepared = c;
        }
        const [jx, jy] = passJitter(k, N, acc.jitter);
        this.writeFrameUniform(c.vp, c.size, c.scene, {
          passSeed: passSeed(k, N, projectSeed, acc.seed >>> 0),
          alphaScale,
          dotScale: N > 1 ? acc.dotScale : 1,
          dotAlpha: 1 / lod,
          proj: jitterProjection(c.vp.proj as Float32Array, jx, jy, W, H),
        });
        const encoder = this.device.createCommandEncoder({ label: `accumulation pass ${k}` });
        this.encodeCompute(encoder);
        for (const li of this.layerList(c)) {
          if (!this.layerInfo(c, li).accumulate) continue;
          const scratch = this.pool.get(W, H, LAYER_FORMAT, 'pass');
          const sp = encoder.beginRenderPass({ label: 'pass', colorAttachments: [{ view: scratch.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }], depthStencilAttachment: this.blockAttachment() });
          this.encodeLayerBlocked(sp, c, li, LAYER_FORMAT);
          sp.end();
          let target = accs.get(li);
          if (!target || target.width !== W || target.height !== H || target.format !== fmt) {
            target?.destroy();
            target = this.device.createTexture({ label: 'accumulator', size: { width: W, height: H }, format: fmt, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
            accs.set(li, target);
          }
          const ap = encoder.beginRenderPass({ label: 'accumulate', colorAttachments: [{ view: target.createView(), loadOp: k === 0 ? 'clear' : 'load', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
          if (additive) this.compositor.fullscreen(ap, fmt, 'accum-add', scratch.createView(), [1, 1, 1, 1]);
          else {
            const w = 1 / (k + 1);
            ap.setBlendConstant({ r: w, g: w, b: w, a: w });
            this.compositor.fullscreen(ap, fmt, 'accum-avg', scratch.createView(), [1, 1, 1, 1]);
          }
          ap.end();
        }
        this.submit(encoder);
        this.pool.releaseAll();
      }
    } finally {
      this.passImageWeight = 1;
    }
    return prepared ?? c0;
  }

  /** Layers outside the accumulation scope: drawn once at full opacity with the plain seed. */
  private renderOnceLayers(doc: PDDocument, c: Content, time: number, lod: number, accs: Map<number, GPUTexture>): number[] {
    const once = this.layerList(c).filter((li) => !this.layerInfo(c, li).accumulate);
    if (!once.length) return once;
    this.prepareContent(doc, c, time);
    this.writeFrameUniform(c.vp, c.size, c.scene, { passSeed: 0, alphaScale: 1, dotScale: 1, dotAlpha: 1 / lod });
    const encoder = this.device.createCommandEncoder({ label: 'layers outside accumulation' });
    this.encodeCompute(encoder);
    for (const li of once) {
      let t = accs.get(li);
      if (!t || t.width !== c.size.canvasW || t.height !== c.size.canvasH || t.format !== LAYER_FORMAT) {
        t?.destroy();
        t = this.device.createTexture({ label: 'layer once', size: { width: c.size.canvasW, height: c.size.canvasH }, format: LAYER_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
        accs.set(li, t);
      }
      const p = encoder.beginRenderPass({ colorAttachments: [{ view: t.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }], depthStencilAttachment: this.blockAttachment() });
      this.encodeLayerBlocked(p, c, li, LAYER_FORMAT);
      p.end();
    }
    this.submit(encoder);
    return once;
  }

  /** Accumulator -> picture factor per layer: resolve scale on the mean of the passes done. */
  private resolveImages(acc: AccumulationSettings, N: number, done: number, accs: Map<number, GPUTexture>, once: number[]) {
    const additive = this.accFormat() === 'rgba32float';
    const images = new Map<number, { view: GPUTextureView; scale: number }>();
    for (const [li, t] of accs) {
      if (once.includes(li)) images.set(li, { view: t.createView(), scale: 1 });
      else images.set(li, { view: t.createView(), scale: resolveScale(acc, N) / (additive ? Math.max(1, done) : 1) });
    }
    return images;
  }

  private renderAccumulated(
    doc: PDDocument, c0: Content, acc: AccumulationSettings, N: number, time: number, outView: GPUTextureView, clear: RGBA,
    bg: Background | null, onion: boolean, rebuild: (t: number) => Content, lod: number, format: GPUTextureFormat = this.format,
  ) {
    const accs = new Map<number, GPUTexture>();
    const once = this.renderOnceLayers(doc, c0, time, lod, accs);
    this.accumulatePasses(doc, c0, acc, N, 0, N, time, accs, rebuild, lod);
    const images = this.resolveImages(acc, N, N, accs, once);
    const encoder = this.device.createCommandEncoder({ label: 'resolve' });
    this.drawLayers(encoder, c0, outView, format, clear, bg, onion, images);
    this.submit(encoder);
    for (const t of accs.values()) t.destroy();
  }

  private disposeProgressive(): null {
    if (this.progressive) for (const t of this.progressive.accs.values()) t.destroy();
    return null;
  }

  /** Progressive viewport: more passes on every idle redraw (same frame, camera, content), up to the limit. */
  private renderProgressive(
    doc: PDDocument, c: Content, acc: AccumulationSettings, time: number, outView: GPUTextureView, clear: RGBA,
    bg: Background, onion: boolean, view: ViewTransform, rebuild?: (t: number) => Content,
  ): number {
    // converge to what a file render draws (the project's passes), capped by the viewport limit
    const N = viewportPasses(acc);
    const W = c.size.canvasW, H = c.size.canvasH;
    const key = [
      this.contentEpoch, time, W, H, Array.from(c.vp.viewProj as Float32Array, (x) => x.toPrecision(6)).join(','),
      view.panX, view.panY, view.zoom, view.rotation, view.flip, JSON.stringify(acc), this.liveState ? 'live' : '', c.bakedStrokes,
    ].join('|');
    let p = this.progressive;
    if (!p || p.key !== key || p.w !== W || p.h !== H) {
      this.disposeProgressive();
      p = this.progressive = { key, done: 0, accs: new Map(), w: W, h: H };
    }
    const once = p.done === 0 ? this.renderOnceLayers(doc, c, time, 1, p.accs) : this.layerList(c).filter((li) => !this.layerInfo(c, li).accumulate);
    if (p.done < N) {
      // grow the batch while the GPU keeps up (about 8 ms of passes per display frame)
      const step = p.done === 0 ? 1 : Math.min(N - p.done, Math.max(1, Math.round(8 / Math.max(0.5, this.gpuMs || 8))));
      // with shutter spread each pass rebuilds the scene at its own time (motion blur); otherwise one content serves all
      this.accumulatePasses(doc, c, acc, N, p.done, p.done + step, time, p.accs, rebuild ?? (() => c), 1);
      p.done += step;
      if (p.done < N) this.scheduleRedraw(0);
    }
    const images = this.resolveImages(acc, N, p.done, p.accs, once);
    const encoder = this.device.createCommandEncoder({ label: 'progressive resolve' });
    this.drawLayers(encoder, c, outView, this.format, clear, bg, onion, images);
    this.submit(encoder);
    return p.done;
  }

  // ---------------------------------------------------------------------------------------------
  // bakes (spec "Baking particles to an image")

  bakeStatus(): BakeStatus[] {
    return this.bakeStates;
  }

  requestBake(ids?: Id[]): void {
    if (!ids) this.forceAllBakes = true;
    else for (const id of ids) this.forcedBakes.add(id);
    this.onNeedsRedraw?.();
  }

  /** Records shown at this frame: the document's bakes plus automatic per-layer bakes. */
  private bakeRecords(doc: PDDocument, scene: EvaluatedScene, isCanvas: boolean, idle: boolean): BakeRecord[] {
    const out = bakesAtFrame(readBakes(doc), scene.frame);
    if (!isCanvas) return out;
    const budget = Number(readParam(scene.settings as unknown as Record<string, unknown>, 'settings', 'render.autoBakeBudget') ?? 2e6);
    const over = this.stats.dots > budget;
    this.autoPending = false;
    doc.layers.forEach((layer) => {
      // the automatic image cache (tilecache/) supersedes per-layer auto bakes on the canvas
      if (layer.autoBake !== true || layer.visible === false || this.imageCacheOn) return;
      const drawing = drawingAt(layer, scene.frame);
      if (!drawing) return;
      const key = `${layer.id}|${drawing.id}`;
      let strokes = this.autoBakes.get(key);
      const all = drawing.strokes;
      // fold new strokes in after pen-up idle, or at once when the live dot count is over budget
      if (!strokes || ((idle || over) && (strokes.length !== all.length || strokes.some((s, i) => s !== all[i])))) {
        strokes = [...all];
        this.autoBakes.set(key, strokes);
      } else if (strokes.length !== all.length || strokes.some((s, i) => s !== all[i])) this.autoPending = true;
      if (strokes.length) {
        out.push({ id: `auto:${key}`, name: `Auto: ${layer.name}`, layer: layer.id, kind: 'view', scope: 'drawing', strokes, frames: [drawing.start, drawing.start + drawing.length - 1], resolution: 1 });
      }
    });
    return out;
  }

  /**
   * Whether a stroke's picture changes with the frame time by itself (not through hashed inputs): Look,
   * dashes, parameter extensions that say so (forces: a time term or a moving ramp). Needs the stroke's bake
   * cache entry for this frame first (the force modifier records the forces reaching it).
   */
  private timeDependence(es: EvaluatedStroke, look: Look | undefined, time?: number, ctx?: ModifierContext) {
    if (ctx && clipSourceOf(es.stroke)) {
      // clip instance: the source stroke at its inner time, extensions from the stroke their scope reads
      const chain = instanceChain(es, ctx);
      const pick = extensionSource(chain);
      const extensions = [];
      for (const e of activeParamExtensions(isSimpleMode(this.doc?.settings))) {
        const st = pick(e);
        if (st && e.needsSlot(st)) extensions.push(e.timeDependent ? { ...e, timeDependent: () => e.timeDependent!(st) } : e);
      }
      return strokeTimeDependence({ look, stroke: chain.source.stroke, extensions, time: chain.ctx.time });
    }
    return strokeTimeDependence({ look, stroke: es.stroke, extensions: activeParamExtensions(isSimpleMode(this.doc?.settings)).filter((e) => e.needsSlot(es.stroke)), time });
  }

  /** Key of everything a bake image depends on. */
  private bakeContentKey(rec: BakeRecord, covered: EvaluatedStroke[], scene: EvaluatedScene, doc: PDDocument, cam: string): string {
    const ctx = { doc, scene, time: scene.time, frame: scene.frame };
    const acc = readAccumulation(scene.settings);
    let varying = false;
    let s = `${rec.kind}|${rec.resolution}|${rec.surface ?? ''}|${this.onionEpoch}|${acc.passes}|${acc.combine}|${acc.compensate}|${acc.dotScale}|${acc.seed}|${scene.settings.seed}|`;
    for (const es of covered) {
      const e = this.cache.get(es, ctx);
      const look = this.resolveLook(doc, scene, es);
      if (this.timeDependence(es, look, scene.time, ctx).frameDependent) varying = true;
      s += `${es.stroke.id}:${e.version}:${e.fingerprint}:${look?.id}:${Array.from(es.model as Float32Array, (x) => x.toPrecision(6)).join(',')}:${JSON.stringify(es.stroke.reveal ?? null)}:${JSON.stringify(es.stroke.dash ?? null)};`;
    }
    if (varying) s += `|f${scene.time}`;
    return hashKey(s) + '|' + cam;
  }

  private resolveBakes(doc: PDDocument, scene: EvaluatedScene, fv: { vp: ViewProjection; size: FrameSize }, view: ViewTransform, isCanvas: boolean) {
    const exclude = new Set<Id>();
    const draws = new Map<number, BakeDraw[]>();
    const now = performance.now();
    const idleMs = 1000 * Number(readParam(scene.settings as unknown as Record<string, unknown>, 'settings', 'render.autoBakeIdle') ?? 2);
    const idle = !this.liveState && !this.liveHeld.length && now - this.lastActivity >= idleMs;
    const records = this.bakeRecords(doc, scene, isCanvas, idle);
    const states: BakeStatus[] = [];
    let waiting = false;
    const view2d = viewMatrix2D(view, fv.size);
    for (const rec of records) {
      const li = doc.layers.findIndex((l) => l.id === rec.layer);
      const ids = new Set(rec.strokes);
      const covered = scene.strokes.filter((es) => es.layerIndex === li && ids.has(es.stroke.id));
      const status: BakeStatus = { id: rec.id, name: rec.name ?? rec.id, layer: rec.layer, strokes: rec.strokes.length, state: 'hidden', auto: rec.id.startsWith('auto:') };
      states.push(status);
      if (li < 0 || !covered.length) continue;
      const bakeCam = rec.kind === 'surface' ? this.surfaceBakeView(rec, covered, scene, doc) : this.viewBakeView(rec, scene);
      if (!bakeCam) continue;
      const camKey = rec.kind === 'surface' ? 'surface' : cameraKey(bakeCam.vp.view as Float32Array, bakeCam.vp.proj as Float32Array);
      const key = this.bakeContentKey(rec, covered, scene, doc, camKey);
      let img = this.bakeImages.get(rec.id, key);
      if (!img) {
        const forced = this.forcedBakes.has(rec.id) || this.forceAllBakes;
        if (forced || idle || !this.bakeImages.hasAny(rec.id)) {
          img = this.renderBakeImage(doc, rec, covered, scene, key, bakeCam);
          this.forcedBakes.delete(rec.id);
          if (rec.frames[0] === rec.frames[1]) this.bakeImages.dropOthers(rec.id, new Set([key]));
        } else {
          status.state = 'stale';
          waiting = true;
          continue;
        }
      }
      status.state = 'valid';
      for (const es of covered) exclude.add(es.stroke.id);
      const m = rec.kind === 'surface'
        ? (mat4.multiply(mat4.create(), fv.vp.viewProj, img.card as unknown as mat4) as Float32Array)
        : (mat4.scale(mat4.create(), view2d, [img.extent ?? 1, img.extent ?? 1, 1]) as Float32Array);
      let list = draws.get(li);
      if (!list) draws.set(li, (list = []));
      list.push({ img, m });
    }
    this.forceAllBakes = false;
    if (isCanvas) {
      this.bakeStates = states;
      this.bakeImages.retain(new Set(records.map((r) => r.id).concat(readBakes(doc).map((r) => r.id))));
      if (waiting || this.autoPending) this.scheduleRedraw(Math.max(50, this.lastActivity + idleMs - now + 20));
    }
    return { exclude, draws };
  }

  /** Bake camera for a view bake: the scene camera over the project frame plus a margin, at resolution x project size. */
  private viewBakeView(rec: BakeRecord, scene: EvaluatedScene): BakeCamera {
    const E = 1 + 2 * VIEW_BAKE_MARGIN;
    const res = Math.min(4, Math.max(0.25, Number(rec.resolution) || 1));
    const max = this.device.limits.maxTextureDimension2D;
    let w = Math.round(scene.settings.width * E * res), h = Math.round(scene.settings.height * E * res);
    const k = Math.min(1, max / Math.max(w, h));
    w = Math.max(1, Math.floor(w * k));
    h = Math.max(1, Math.floor(h * k));
    const fv = frameView(scene, w, h, { panX: 0, panY: 0, zoom: 1 / (E * FIT_MARGIN), rotation: 0, flip: false });
    return { vp: fv.vp, size: fv.size, camera: fv.camera, extent: E };
  }

  /** Bake camera for a surface bake: orthographic, straight onto the plane, covering the strokes. */
  private surfaceBakeView(rec: BakeRecord, covered: EvaluatedStroke[], scene: EvaluatedScene, doc: PDDocument): BakeCamera | null {
    const sid = rec.surface ?? covered[0].stroke.surface;
    const world = (scene.worldMatrices.get(sid) as mat4 | undefined) ?? mat4.create();
    const inv = mat4.invert(mat4.create(), world);
    if (!inv) return null;
    const ctx = { doc, scene, time: scene.time, frame: scene.frame };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, pad = 0;
    for (const es of covered) {
      const b = this.cache.get(es, ctx).baked;
      const m = mat4.multiply(mat4.create(), inv, es.model);
      for (let i = 0; i < b.count; i++) {
        const o = i * SAMPLE_FLOATS;
        const x = b.data[o], y = b.data[o + 1], z = b.data[o + 2];
        const px = m[0] * x + m[4] * y + m[8] * z + m[12];
        const py = m[1] * x + m[5] * y + m[9] * z + m[13];
        x0 = Math.min(x0, px); x1 = Math.max(x1, px);
        y0 = Math.min(y0, py); y1 = Math.max(y1, py);
        pad = Math.max(pad, b.data[o + 3] + b.data[o + 11] * 3);
      }
    }
    if (!Number.isFinite(x0)) return null;
    pad += 8;
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const bw = x1 - x0, bh = y1 - y0;
    const tpu = Math.max(0.05, Number(rec.resolution) || 1);
    const max = Math.min(4096, this.device.limits.maxTextureDimension2D);
    const k = Math.min(1, max / Math.max(bw * tpu, bh * tpu));
    const w = Math.max(1, Math.round(bw * tpu * k)), h = Math.max(1, Math.round(bh * tpu * k));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const camWorld = mat4.multiply(mat4.create(), world, mat4.fromTranslation(mat4.create(), [cx, cy, 0]));
    const view = mat4.invert(mat4.create(), camWorld)!;
    const proj = mat4.orthoZO(mat4.create(), -bw / 2, bw / 2, -bh / 2, bh / 2, -1e5, 1e5);
    const viewProj = mat4.multiply(mat4.create(), proj, view);
    const camera: CameraState = { projection: 'orthographic', world: camWorld, fovY: 0, orthoHeight: bh, near: -1e5, far: 1e5 };
    const vp: ViewProjection = { view, proj, viewProj, invViewProj: mat4.invert(mat4.create(), viewProj) ?? mat4.create(), pxScale: h / bh, camera, viewTransform: identityView() };
    const size: FrameSize = { frameW: w, frameH: h, canvasW: w, canvasH: h };
    const card = mat4.multiply(mat4.create(), camWorld, mat4.fromScaling(mat4.create(), [bw / 2, bh / 2, 1])) as Float32Array;
    return { vp, size, camera, card };
  }

  /** Render a bake image: the covered strokes only, with the project's accumulation passes. */
  private renderBakeImage(doc: PDDocument, rec: BakeRecord, covered: EvaluatedStroke[], scene: EvaluatedScene, key: string, cam: BakeCamera): BakeImage {
    const img = this.bakeImages.create(rec.id, key, cam.size.canvasW, cam.size.canvasH);
    img.extent = cam.extent;
    img.card = cam.card;
    const only = new Set(covered.map((es) => es.stroke.id));
    const acc = readAccumulation(scene.settings);
    const c = this.buildContent(doc, scene, cam.vp, cam.size, cam.camera, { lod: 1, live: false, only });
    const N = acc.passes;
    if (N <= 1) {
      this.prepareContent(doc, c, scene.time);
      this.writeFrameUniform(cam.vp, cam.size, scene, { passSeed: 0, alphaScale: 1, dotScale: 1, dotAlpha: 1 });
      const encoder = this.device.createCommandEncoder({ label: 'bake' });
      this.encodeCompute(encoder);
      const p = encoder.beginRenderPass({ label: 'bake', colorAttachments: [{ view: img.view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      for (const li of this.layerList(c)) this.encodeLayer(p, c, li, BAKE_FORMAT);
      p.end();
      this.submit(encoder);
    } else {
      const accs = new Map<number, GPUTexture>();
      this.accumulatePasses(doc, c, acc, N, 0, N, scene.time, accs, () => c, 1);
      const images = this.resolveImages(acc, N, N, accs, []);
      const encoder = this.device.createCommandEncoder({ label: 'bake resolve' });
      const p = encoder.beginRenderPass({ label: 'bake resolve', colorAttachments: [{ view: img.view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      for (const [, im] of images) this.compositor.fullscreen(p, BAKE_FORMAT, 'normal', im.view, [im.scale, im.scale, im.scale, im.scale]);
      p.end();
      this.submit(encoder);
      for (const t of accs.values()) t.destroy();
    }
    this.pool.releaseAll();
    return img;
  }

  // ---------------------------------------------------------------------------------------------
  // render clips (engine/comps; docs/ARCHITECTURE.md "Comps and clips")

  /**
   * Images of a scene's render clips, rendered (or found by content key) before the scene's own content is
   * built: an inner render prepares, submits and releases the pool like a bake. Each is drawn as a card
   * `m = viewProj x clip matrix x scale(innerW / 2, innerH / 2, 1)` (the inner frame on the inner Home Plane,
   * 1 unit = 1 px), at its comp layer's place, picking as its clip.
   */
  private resolveClipImages(scene: EvaluatedScene, vp: ViewProjection, size: FrameSize, mode: ClipImageMode, depth = 0): ClipDraws | undefined {
    const renders = scene.clipRenders;
    if (!renders?.length) return undefined;
    if (depth === 0) this.lookHashes.clear();
    const out: ClipDraws = new Map();
    for (const r of renders) {
      const W = Math.max(1, r.scene.settings.width), H = Math.max(1, r.scene.settings.height);
      const card = m4mul(r.matrix, mat4.fromScaling(mat4.create(), [W / 2, H / 2, 1]));
      const m = mat4.multiply(mat4.create(), vp.viewProj, card as mat4) as Float32Array;
      const img = this.clipImage(r, clipResolution(m, size, W, H, mode.final), mode, depth);
      if (!img) continue;
      const t = r.tint;
      let list = out.get(r.layerIndex);
      if (!list) out.set(r.layerIndex, (list = []));
      list.push({
        draw: { img, m, tint: [t, t, t, t] },
        before: r.before,
        pick: { id: r.pickClipId, data: CARD_SAMPLES, count: 6, model: card, area: true, clip: { clipId: r.pickClipId, layerId: r.pickLayerId, compId: r.compId } },
      });
    }
    return out;
  }

  /** The image of one render clip at a resolution factor: from the LRU by content key, else rendered now. */
  private clipImage(r: ClipRender, res: number, mode: ClipImageMode, depth: number): BakeImage | null {
    const rs = renderClipScene(r);
    const max = Math.min(8192, this.device.limits.maxTextureDimension2D);
    let w = Math.round(rs.settings.width * res), h = Math.round(rs.settings.height * res);
    const k = Math.min(1, max / Math.max(w, h, 1));
    w = Math.max(1, Math.floor(w * k));
    h = Math.max(1, Math.floor(h * k));
    // the inner comp's own render camera and frame (inner cameras are used only here, never in 'scene' mode)
    // zoom cancels the editor's fit margin: the image is exactly the inner frame (the card is W x H units)
    const fv = frameView(rs, w, h, { ...identityView(), zoom: 1 / FIT_MARGIN });
    const nested = depth + 1 < MAX_COMP_DEPTH ? this.resolveClipImages(rs, fv.vp, fv.size, mode, depth + 1) : undefined;
    const acc = readAccumulation(rs.settings);
    const N = mode.final && !mode.sub && !rs.simple ? Math.max(1, acc.passes) : 1;
    const key = this.clipImageKey(r, rs, fv, w, h, N, mode, nested);
    const id = `clip:${r.key}`;
    const hit = this.clipImages.get(id, key);
    if (hit) return hit;
    const img = this.clipImages.create(id, key, w, h);
    const saved = { fb: this.fb, block: this.blockDepth, weight: this.passImageWeight };
    this.fb = null;
    this.blockDepth = null;
    this.passImageWeight = 1;
    try {
      const c = this.buildContent(r.view, rs, fv.vp, fv.size, fv.camera, { lod: mode.lod, live: false, clipDraws: nested });
      const clear: RGBA = [0, 0, 0, 0];
      if (N <= 1) {
        this.prepareContent(r.view, c, rs.time);
        // the frame uniform carries the inner time: boil / flow / flipbooks follow the clip's inner time
        this.writeFrameUniform(fv.vp, fv.size, rs, { passSeed: 0, alphaScale: 1, dotScale: 1, dotAlpha: 1 / mode.lod });
        const encoder = this.device.createCommandEncoder({ label: 'render clip' });
        this.encodeCompute(encoder);
        this.drawLayers(encoder, c, img.view, BAKE_FORMAT, clear, null, false, null);
        this.submit(encoder);
      } else {
        this.renderAccumulated(r.view, c, acc, N, rs.time, img.view, clear, null, false, () => c, 1, BAKE_FORMAT);
      }
    } finally {
      this.pool.releaseAll();
      this.fb = saved.fb;
      this.blockDepth = saved.block;
      this.passImageWeight = saved.weight;
    }
    return img;
  }

  /**
   * Content key of a render clip's image: changes only when the inner picture does (baked samples by content
   * hash, Looks, models, parameter blocks, inner layers, camera, size, quality, nested images; the inner time
   * only when something in it reads the time by itself). A static inner comp renders once; retiming a keyed
   * one finds earlier times in the LRU.
   */
  private clipImageKey(r: ClipRender, rs: EvaluatedScene, fv: { vp: ViewProjection }, w: number, h: number, N: number, mode: ClipImageMode, nested: ClipDraws | undefined): string {
    const doc = r.view;
    const ctx: ModifierContext = { doc, scene: rs, time: rs.time, frame: rs.frame };
    const acc = readAccumulation(rs.settings);
    const hs = new Hasher().str(r.compId).u32(w).u32(h).u32(N).num(mode.lod).u32(mode.final ? 1 : 0).str(JSON.stringify(acc)).num(Number(rs.settings.seed ?? 0))
      .u32(this.onionEpoch).u32(this.gpuEpoch).num(this.quality.densityScale).num(this.quality.tessellation).str(this.format)
      .floats(fv.vp.view as Float32Array).floats(fv.vp.proj as Float32Array);
    rs.layers?.forEach((l, li) => hs.str(`${l.id}|${l.visible}|${layerOpacityKey(rs, li)}|${String(l.blend ?? '')}|${l.accumulate}`));
    let frameDep = false;
    this.strokeParams.begin();
    for (const es of rs.strokes) {
      const e = this.cache.get(es, ctx);
      const look = this.resolveLook(doc, rs, es);
      hs.str(es.stroke.id).str(this.sampleHash(es.stroke.id, e)).str(look ? this.lookHash(doc, look) : '').u32(es.layerIndex).u32(es.stroke.seed >>> 0).floats(es.model as Float32Array);
      for (const c of e.baked.copies) hs.floats(c);
      this.instanceParams(es, ctx, e.baked.length);
      if (!frameDep && this.timeDependence(es, look, rs.time, ctx).frameDependent) frameDep = true;
    }
    hs.floats(this.strokeParams.data, 0, this.strokeParams.byteLength / 4);
    if (frameDep) hs.num(rs.time);
    if (nested) for (const [li, list] of nested) for (const d of list) hs.u32(li).str((d.draw.img as BakeImage).key).floats(d.draw.m).floats(d.draw.tint).str(d.before ?? '');
    return hs.hex();
  }

  private scheduleRedraw(ms: number) {
    if (this.redrawTimer) return;
    this.redrawTimer = setTimeout(() => {
      this.redrawTimer = null;
      this.onNeedsRedraw?.();
    }, Math.max(0, ms));
  }

  // ---------------------------------------------------------------------------------------------

  private createLiveApi(): LiveStrokeApi {
    const self = this;
    return {
      begin(p) {
        if (self.liveState) this.end();
        const capacity = 2048;
        const builder = new LiveStrokeBuilder(p.color, p.spacing);
        if (p.unitScale && p.unitScale > 0) builder.unitScale = p.unitScale;
        self.liveState = { builder, params: p, offset: self.cache.arena.alloc(capacity), capacity, uploadedFrom: 0, handle: 0 };
        self.lastActivity = self.lastInteract = performance.now();
      },
      append(point, channels) {
        const s = self.liveState;
        if (!s) return;
        const from = s.builder.push(point, channels);
        s.uploadedFrom = Math.min(s.uploadedFrom, from);
        self.lastActivity = self.lastInteract = performance.now();
      },
      end() {
        const s = self.liveState;
        if (!s) return;
        self.cache.arena.release(s.offset, s.capacity);
        self.liveState = null;
        self.lastActivity = self.lastInteract = performance.now();
      },
      hold() {
        const s = self.liveState;
        if (!s) return 0;
        s.handle = ++self.liveHandles;
        self.liveHeld.push(s);
        self.liveState = null;
        self.lastActivity = self.lastInteract = performance.now();
        return s.handle;
      },
      release(handle) {
        const i = self.liveHeld.findIndex((h) => h.handle === handle);
        if (i < 0) return;
        const [s] = self.liveHeld.splice(i, 1);
        self.cache.arena.release(s.offset, s.capacity);
        self.lastActivity = performance.now();
        self.onNeedsRedraw?.();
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

  private writeFrameUniform(vp: ViewProjection, size: FrameSize, scene: EvaluatedScene, x: FrameUniformExtra) {
    const f = new Float32Array(FRAME_UNIFORM_BYTES / 4);
    const u = new Uint32Array(f.buffer);
    f.set(vp.view as Float32Array, 0);
    f.set(x.proj ?? (vp.proj as Float32Array), 16);
    f[32] = size.canvasW;
    f[33] = size.canvasH;
    f[34] = vp.pxScale;
    f[35] = scene.time;
    f[36] = scene.frame;
    f[37] = scene.settings.fps;
    u[38] = x.passSeed >>> 0;
    f[39] = x.alphaScale;
    f[40] = x.dotScale;
    // render-quality density multipliers keep the ink (more, fainter dots), like the level of detail
    f[41] = x.dotAlpha / this.quality.densityScale;
    f[42] = x.debugTint ?? 0;
    this.device.queue.writeBuffer(this.frameUniform, 0, f);
  }

  pickStroke(px: number, py: number, tolerancePx = 6): Id | null {
    return this.pickAt(px, py, tolerancePx)?.id ?? null;
  }

  pickAt(px: number, py: number, tolerancePx = 6): PickHit | null {
    const lf = this.lastFrame;
    if (!lf) return null;
    const k = pickCandidateAt(this.pickCands, lf.vp, lf.size, px, py, tolerancePx);
    if (k < 0) return null;
    const c = this.pickCands[k];
    return c.clip ? { kind: 'clip', id: c.clip.clipId, ...c.clip } : { kind: 'stroke', id: c.id };
  }

  strokeOutline(id: Id): Float32Array | null {
    const lf = this.lastFrame;
    const c = this.pickCands.find((p) => p.id === id);
    // a clip id names many candidates: clipOutlines
    if (!lf || !c || c.clip) return null;
    if (c.rings) return projectRings(c.rings, c.model, lf.vp, lf.size);
    return projectBaked(c, lf.vp, lf.size);
  }

  clipOutlines(clipId: Id): Float32Array[] {
    const lf = this.lastFrame;
    if (!lf) return [];
    const out: Float32Array[] = [];
    for (const c of this.pickCands) {
      if (c.clip?.clipId !== clipId) continue;
      if (!c.clip.strokeId) {
        // a render clip's card: its outline (corners, closed)
        const pts = projectBaked(c, lf.vp, lf.size);
        out.push(Float32Array.from([...pts.subarray(0, 3), ...pts.subarray(3, 6), ...pts.subarray(6, 9), ...pts.subarray(15, 18), ...pts.subarray(0, 3)]));
      } else out.push(c.rings ? projectRings(c.rings, c.model, lf.vp, lf.size) : projectBaked(c, lf.vp, lf.size));
    }
    return out;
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
    // ghost images are keyed by the camera without the 2D view: navigation re-uses them transformed
    const fv0 = frameView(scene, width, height, identityView(), opts.camera);
    const viewKey = `${width}x${height}|${Array.from(fv0.vp.view as Float32Array).join(',')}|${Array.from(fv0.vp.proj as Float32Array).join(',')}|${this.onionEpoch}`;
    const view2d = viewMatrix2D(opts.view ?? identityView(), fv.size) as Float32Array;
    const ghostView = { view2d, viewKey: new Hasher().floats(view2d).num(fv.vp.pxScale).hex(), moving: performance.now() - this.lastViewMotion < MOTION_MS };
    const scenes = new Map<number, EvaluatedScene>([[scene.frame, scene]]);
    const sceneAt = (f: number) => {
      let s = scenes.get(f);
      if (!s) scenes.set(f, (s = this.evalScene(doc, f, false)));
      return s;
    };
    const reqs = plans.map((plan) => {
      const strokes = this.ghostStrokes(doc, plan.entries, sceneAt);
      const contentKey = `${viewKey}|${plan.key}|` + strokes.map((g) => `${g.es.stroke.id}:${g.es.animated ? 'a' + g.scene.frame : g.entry.version}`).join(',');
      return {
        plan, contentKey,
        render: (target: GPUTextureView, ex: number, ey: number, w: number, h: number) => this.drawGhost(target, strokes, marginView(fv, ex, ey, w, h), req.settings.style, plans.length),
      };
    });
    this.onion.update(reqs, width, height, req.settings.placement === 'front', ghostView);
    if (this.onion.stale) this.scheduleRedraw(this.lastViewMotion + MOTION_MS + 10 - performance.now());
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
    const ordered: OrderedItem[] = [];
    this.strokeParams.begin();
    const opts: ContentOptions = { lod: 1, live: false };
    for (const { es, scene, entry } of strokes) {
      const paramSlot = this.strokeParams.add(es.stroke, entry.baked.length, scene.time / Math.max(1, scene.settings.fps));
      const look = this.resolveLook(doc, scene, es);
      if (!look) continue;
      const models = [es.model, ...entry.baked.copies.map((c) => mat4.multiply(mat4.create(), es.model, c as mat4))];
      this.pushLookItems(ordered, look, models, models.map(() => paramSlot), models.map(() => es.stroke.seed), es, entry, opts);
    }
    // ghosts: plain-line mode swaps every look for one thin line; as rendered scales particle density
    const ghost = ghostItems(itemsByType(ordered), style, ghostCount);
    const ghostOrdered: OrderedItem[] = [];
    for (const [type, list] of ghost) for (const item of list) ghostOrdered.push({ type, blend: blendName(readParam<string>(item.style, `style:${type}`, 'blend')), item });
    ghostOrdered.sort((a, b) => a.item.layerIndex - b.item.layerIndex);
    const groups = assignDrawGroups(ghostOrdered);
    const scene = strokes[0].scene;
    const c: Content = { scene, vp: fv.vp, size: fv.size, byType: itemsByType(ghostOrdered), byLayer: groupsByLayer(groups), pick: [], eraseLayers: new Set(), bakeDraws: new Map(), bakedStrokes: 0 };
    this.prepareContent(doc, c, scene.time);
    this.writeFrameUniform(fv.vp, fv.size, scene, { passSeed: 0, alphaScale: 1, dotScale: 1, dotAlpha: 1 });
    const encoder = this.device.createCommandEncoder({ label: 'onion ghost' });
    this.encodeCompute(encoder);
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
    for (const li of this.layerList(c)) this.encodeLayer(pass, c, li, this.format);
    pass.end();
    this.submit(encoder);
  }

  private clearTarget(target: GPUTextureView) {
    const encoder = this.device.createCommandEncoder({ label: 'onion clear' });
    encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] }).end();
    this.device.queue.submit([encoder.finish()]);
  }

  // ---------------------------------------------------------------------------------------------
  // automatic image cache (tilecache/deps.ts explains the design)

  private imageCacheOn = false;
  /** Render quality multipliers of the frame being rendered (RenderOptions densityScale / tessellation). */
  private quality = { densityScale: 1, tessellation: 1 };
  /** RenderOptions.cameraId of the frame being rendered. */
  private lookCamera: string | undefined;
  /**
   * evaluateScene with the frame's look-through camera swapped in (frameCamera.sceneWithCamera), and its
   * clips expanded (engine/comps/expand.ts: 'scene' clips become instance strokes, 'render' clips
   * `clipRenders`). `clips` false: the document's own strokes only (onion ghosts).
   */
  private evalScene(doc: PDDocument, t: number, clips = true): EvaluatedScene {
    const scene = sceneWithCamera(evaluateScene(doc, t), this.lookCamera);
    if (clips && scene.clips?.length) expandClips(scene, doc, { views: this.viewsFor(doc) });
    return scene;
  }

  /** Comp views shared by every evaluation until the content changes (one view per comp, core/comps compView). */
  private viewsFor(doc: PDDocument): Map<Id, PDDocument> {
    const root = rootDocument(doc);
    const v = this.compViews;
    if (v.epoch !== this.contentEpoch || v.root !== root) {
      v.epoch = this.contentEpoch;
      v.root = root;
      v.views = new Map();
    }
    return v.views;
  }
  /** Weight of bake / cache images inside the accumulation pass being encoded (1 outside passes). */
  private passImageWeight = 1;
  /** Feedback trails (feedback/feedback.ts): ping-pong state per layer and render context. */
  private feedbackPass: FeedbackPass | null = null;
  /** Feedback layers of the frame being rendered (set in renderFrame, used by drawLayers). */
  private fb: FeedbackFrame | null = null;
  private fbWarp = new Map<string, GPUTexture>();
  /** Last canvas camera / 2D view change (navigation); manipulator edits only set lastMotion. */
  private lastViewMotion = -1e9;
  private cacheStats: ImageCacheStats | undefined;
  /** Last frame's run plan per layer (debugging). */
  lastRuns: { layer: number; runs: { kind: string; strokes: number; cost: number; animated: boolean }[] }[] = [];

  setCacheDebug(on: boolean): void {
    this.cacheDebug = on;
    this.onNeedsRedraw?.();
  }

  /**
   * Dependency hash of a Look as resolved (params + the curves it names). Cached per Look object for one
   * frame only: commands edit Looks in place.
   */
  private lookHashes = new Map<Look, string>();
  private lookHash(doc: PDDocument, look: Look): string {
    let h = this.lookHashes.get(look);
    if (h) return h;
    const json = lookRenderJson(look);
    const hs = new Hasher().str(json);
    for (const c of doc.curves) if (json.includes(`"${c.id}"`)) hs.str(JSON.stringify(c));
    h = hs.hex();
    this.lookHashes.set(look, h);
    return h;
  }

  /** Hash of a stroke's baked samples (re-hashed only when its bake version changes). */
  private sampleHash(id: Id, e: BakeEntry): string {
    const prev = this.dataHashes.get(id);
    if (prev && prev.v === e.version) return prev.h;
    const h = new Hasher().u32(e.baked.count).num(e.baked.length).floats(e.baked.data, 0, e.baked.count * SAMPLE_FLOATS).hex();
    this.dataHashes.set(id, { v: e.version, h });
    return h;
  }

  /**
   * Plan this frame's cached runs per layer, render missing images (incrementally when a cached image
   * is a prefix), and return the strokes to skip with the image at each run's first stroke.
   */
  private resolveImageCache(
    doc: PDDocument, scene: EvaluatedScene, fv: { vp: ViewProjection; size: FrameSize; camera: CameraState }, view: ViewTransform,
    camera: CameraState | undefined, moving: boolean, exclude: Set<Id>, passes: number, lod = 1, fast = false, clipDraws?: ClipDraws,
  ): Map<Id, ImageDraw | null> {
    const now = performance.now();
    const t0 = now;
    this.images.frame();
    this.lookHashes.clear();
    const W = fv.size.canvasW, H = fv.size.canvasH;
    const acc = readAccumulation(scene.settings);
    // camera key: everything global the pictures depend on, without the 2D view
    const fv0 = frameView(scene, W, H, identityView(), camera);
    const cam = new Hasher().floats(fv0.vp.view as Float32Array).floats(fv0.vp.proj as Float32Array).u32(W).u32(H).u32(passes)
      .str(JSON.stringify(acc)).num(Number(scene.settings.seed ?? 0)).u32(this.gpuEpoch).str(this.format).num(lod).hex();
    const view2d = viewMatrix2D(view, fv.size) as Float32Array;
    const viewKey = new Hasher().floats(view2d).num(fv.vp.pxScale).hex();

    // per-stroke dependency hashes, in draw order per layer (same order as buildContent)
    const ctx = { doc, scene, time: scene.time, frame: scene.frame };
    const seconds = scene.time / Math.max(1, scene.settings.fps);
    this.strokeParams.begin();
    const list = orderStrokesForView(scene.strokes, fv.camera, (es) => {
      const b = this.cache.get(es, ctx).baked;
      const off = Math.floor(b.count / 2) * SAMPLE_FLOATS;
      return [b.data[off], b.data[off + 1], b.data[off + 2]];
    });
    type Pending = { es: EvaluatedStroke; h: Hasher; ext: boolean; cs: CacheStroke };
    const pending: Pending[] = [];
    const ownSlots = new Set<number>();
    const layerFlags = new Map<number, { isolated: boolean }>();
    for (const es of list) {
      if (exclude.has(es.stroke.id)) continue;
      // a layer holding a render clip's image draws live (cached runs would put the image out of order)
      if (clipDraws?.has(es.layerIndex)) continue;
      const entry = this.cache.get(es, ctx);
      const look = this.resolveLook(doc, scene, es);
      if (!look) continue;
      const clip = clipSourceOf(es.stroke);
      const models = entry.baked.copies.length ? [es.model, ...entry.baked.copies.map((c) => mat4.multiply(mat4.create(), es.model, c as mat4))] : [es.model];
      const h = new Hasher().str(es.stroke.id).str(this.sampleHash(es.stroke.id, entry)).str(this.lookHash(doc, look)).u32(es.layerIndex).u32(es.stroke.seed >>> 0);
      const slot = clip ? this.instanceParams(es, ctx, entry.baked.length) : this.strokeParams.add(es.stroke, entry.baked.length, seconds);
      const slots = [slot];
      for (let ci = 1; ci < models.length; ci++) {
        const copy = entry.baked.copies[ci - 1] as CopyMatrix;
        h.u32((copy.seedOffset ?? 0) >>> 0);
        if (!copyNeedsParams(copy)) slots.push(slot);
        else slots.push(clip ? this.instanceParams(es, ctx, entry.baked.length, copy) : this.strokeParams.add(copyParamStroke(es.stroke, copy, doc, scene.time), entry.baked.length, seconds));
      }
      for (const m of models) h.floats(m as Float32Array);
      for (const sl of slots) {
        ownSlots.add(sl);
        if (sl > 0) h.floats(this.strokeParams.data, sl * STROKE_PARAM_FLOATS, (sl + 1) * STROKE_PARAM_FLOATS);
      }
      const ext = !!clip || activeParamExtensions(scene.simple).some((e) => e.needsSlot(es.stroke));
      let blendSafe = true;
      let cost = 0;
      for (const st of look.styles) {
        if (!this.styleUsable(st)) continue;
        const blend = blendName(readParam<string>(st, `style:${st.type}`, 'blend'));
        if (blend !== 'normal') blendSafe = false;
        if (blend === 'erase') layerFlags.set(es.layerIndex, { isolated: true });
        cost += st.type === 'particles'
          ? planDots({ length: entry.baked.length, meanWidth: entry.baked.meanWidth, meanDensity: entry.baked.meanDensity, lodScale: 1 } as StyleItem, st).count * models.length
          : entry.baked.count * 8 * models.length;
      }
      const frameDependent = this.timeDependence(es, look, scene.time, ctx).frameDependent;
      if (frameDependent) h.num(scene.time);
      const L = es.layer as unknown as Record<string, unknown>;
      if (Number(L.opacity ?? 1) < 0.9999 || blendName(L.blend) !== 'normal') layerFlags.set(es.layerIndex, { isolated: true });
      pending.push({ es, h, ext, cs: { id: es.stroke.id, hash: '', hot: false, blendSafe, frameDependent, cost } });
    }
    // shared parameter slots (force table, depth record) feed strokes with parameter extensions
    const shared = new Hasher();
    const used = this.strokeParams.byteLength / 4 / STROKE_PARAM_FLOATS;
    for (let sl = 1; sl < used; sl++) if (!ownSlots.has(sl)) shared.floats(this.strokeParams.data, sl * STROKE_PARAM_FLOATS, (sl + 1) * STROKE_PARAM_FLOATS);
    const sharedHex = shared.hex();
    const byLayer = new Map<number, CacheStroke[]>();
    for (const p of pending) {
      if (p.ext) p.h.str(sharedHex);
      p.cs.hash = p.h.hex();
      p.cs.hot = this.hot.observe(p.cs.id, p.cs.hash, scene.frame, now);
      let l = byLayer.get(p.es.layerIndex);
      if (!l) byLayer.set(p.es.layerIndex, (l = []));
      l.push(p.cs);
    }
    const known = new Set(doc.strokes.map((s) => s.id));
    if (scene.clips?.length) for (const es of scene.strokes) if (es.stroke.__clip !== undefined) known.add(es.stroke.id);
    this.hot.retain(known);

    const out = new Map<Id, ImageDraw | null>();
    const stats: ImageCacheStats = { cachedStrokes: 0, liveStrokes: 0, hits: 0, rendered: 0, incremental: 0, invalidations: this.hot.invalidations, images: 0, bytes: 0 };
    let refine = false;
    this.lastRuns = [];
    const tint: [number, number, number, number] = this.cacheDebug ? [0.45, 1, 0.45, 1] : [1, 1, 1, 1];
    for (const [li, strokes] of byLayer) {
      const runs = planRuns(strokes, { isolated: layerFlags.get(li)?.isolated ?? false, maxRuns: 8, minRunCost: 12000 });
      this.lastRuns.push({ layer: li, runs: runs.map((r) => ({ kind: r.kind, strokes: r.ids.length, cost: r.cost, animated: r.frameDependent })) });
      for (const run of runs) {
        if (run.kind === 'live') {
          stats.liveStrokes += run.ids.length;
          continue;
        }
        const content = runKey(li, run, scene.time);
        let img = this.images.get(content, cam, viewKey);
        if (img) stats.hits++;
        else {
          const alt = this.images.anyView(content, cam);
          const exact = alt ? viewDeltaExact(viewDelta(view2d, alt.view2d), W, H, alt.ex, alt.ey) : false;
          if (alt && (exact || moving)) {
            img = alt;
            stats.hits++;
            if (!exact) refine = true;
          } else if (moving || (fast && run.frameDependent)) {
            // navigating with nothing to transform: draw live (level of detail) until idle
            // (also animated strokes while playing or scrubbing: their picture is new on every frame, so
            // rendering it at full detail first would cost more than drawing it reduced)
            stats.liveStrokes += run.ids.length;
            continue;
          } else {
            img = this.renderRunImage(doc, scene, fv, li, run.ids, run.hashes, content, cam, view2d, viewKey, passes, stats, lod);
            this.images.dropStaleViews(content, cam, viewKey);
          }
        }
        stats.cachedStrokes += run.ids.length;
        const m = mat4.multiply(mat4.create(), viewDelta(view2d, img.view2d), mat4.fromScaling(mat4.create(), [img.ex, img.ey, 1])) as Float32Array;
        run.ids.forEach((id, i) => out.set(id, i === 0 ? { img, m, tint } : null));
      }
    }
    const st = this.images.stats;
    stats.images = st.images;
    stats.bytes = st.bytes;
    this.cacheStats = stats;
    // settle hot strokes into the images after they cool down; refine transformed images when idle
    const cool = this.hot.nextCooldown(now);
    if (cool < Infinity) this.scheduleRedraw(cool - now + 15);
    if (refine) this.scheduleRedraw(this.lastViewMotion + MOTION_MS + 10 - now);
    if (stats.rendered && performance.now() - t0 > 250) console.info(`[engine] image cache: rendered ${stats.rendered} run(s) in ${(performance.now() - t0).toFixed(0)} ms`);
    return out;
  }

  /** Render one cached run (canvas + margin, current camera and view); incremental over a prefix image when possible. */
  private renderRunImage(
    doc: PDDocument, scene: EvaluatedScene, fv: { vp: ViewProjection; size: FrameSize; camera: CameraState }, li: number, ids: Id[], hashes: string[],
    content: string, cam: string, view2d: Float32Array, viewKey: string, passes: number, stats: ImageCacheStats, lod = 1,
  ): CacheImage {
    const W = fv.size.canvasW, H = fv.size.canvasH;
    const mx = Math.round(W * IMAGE_MARGIN), my = Math.round(H * IMAGE_MARGIN);
    const max = this.device.limits.maxTextureDimension2D;
    const w = Math.min(max, W + 2 * mx), h = Math.min(max, H + 2 * my);
    const ex = w / W, ey = h / H;
    // incremental: a cached image of this layer and view whose members are a prefix of ours
    const cands = passes === 1 ? this.images.sameView(li, cam, viewKey).filter((c) => c.width === w && c.height === h) : [];
    const pi = longestPrefix(hashes, cands.map((c) => c.members));
    const prefix = pi >= 0 ? cands[pi] : undefined;
    const img = this.images.create({ content, cam, view2d, viewKey, members: [...hashes], layerIndex: li, width: w, height: h, ex, ey });
    const proj = mat4.multiply(mat4.create(), mat4.fromScaling(mat4.create(), [1 / ex, 1 / ey, 1]), fv.vp.proj);
    const viewProj = mat4.multiply(mat4.create(), proj, fv.vp.view);
    const vp: ViewProjection = { ...fv.vp, proj, viewProj, invViewProj: mat4.invert(mat4.create(), viewProj) ?? mat4.create() };
    const size: FrameSize = { ...fv.size, canvasW: w, canvasH: h };
    const only = new Set(prefix ? ids.slice(prefix.members.length) : ids);
    const c = this.buildContent(doc, scene, vp, size, fv.camera, { lod, live: false, only });
    stats.rendered++;
    if (passes <= 1) {
      this.prepareContent(doc, c, scene.time);
      this.writeFrameUniform(vp, size, scene, { passSeed: 0, alphaScale: 1, dotScale: 1, dotAlpha: 1 / lod });
      const encoder = this.device.createCommandEncoder({ label: 'image cache' });
      if (prefix) {
        encoder.copyTextureToTexture({ texture: prefix.tex }, { texture: img.tex }, { width: w, height: h });
        stats.incremental++;
      }
      this.encodeCompute(encoder);
      const p = encoder.beginRenderPass({ label: 'image cache', colorAttachments: [{ view: img.view, loadOp: prefix ? 'load' : 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      for (const l of this.layerList(c)) this.encodeLayer(p, c, l, this.format);
      p.end();
      this.submit(encoder);
    } else {
      const acc = readAccumulation(scene.settings);
      const accs = new Map<number, GPUTexture>();
      this.accumulatePasses(doc, c, acc, passes, 0, passes, scene.time, accs, () => c, lod);
      const images = this.resolveImages(acc, passes, passes, accs, []);
      const encoder = this.device.createCommandEncoder({ label: 'image cache resolve' });
      const p = encoder.beginRenderPass({ label: 'image cache resolve', colorAttachments: [{ view: img.view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      for (const [, im] of images) this.compositor.fullscreen(p, this.format, 'normal', im.view, [im.scale, im.scale, im.scale, im.scale]);
      p.end();
      this.submit(encoder);
      for (const t of accs.values()) t.destroy();
    }
    this.pool.releaseAll();
    return img;
  }

  destroy() {
    if (this.redrawTimer) clearTimeout(this.redrawTimer);
    this.disposeProgressive();
    this.onion.destroy();
    this.meshDraw?.destroy();
    this.feedbackPass?.destroy();
    for (const t of this.fbWarp.values()) t.destroy();
    this.gpuTimer?.destroy();
    for (const r of this.renderers.values()) r.destroy();
    this.sprites.destroy();
    this.ribbonTex.destroy();
    this.background.destroy();
    this.compositor.destroy();
    this.pool.destroy();
    this.bakeImages.destroy();
    this.images.destroy();
    this.frameUniform.destroy();
    this.sampleBuffer.destroy();
    this.lutBuffer.destroy();
    this.strokeParamBuffer.destroy();
    // React Strict Mode builds two engines on one canvas: only the context's current owner unconfigures it
    if (canvasOwners.get(this.canvas) === this) {
      canvasOwners.delete(this.canvas);
      this.context.unconfigure();
    }
  }

  /**
   * The canvas texture for this frame, or null when the context cannot give one (not configured yet,
   * unconfigured by another engine on the same canvas, zero size): reconfigure once, else skip the frame.
   */
  private currentTexture(): GPUTexture | null {
    try {
      return this.context.getCurrentTexture();
    } catch {
      try {
        this.context.configure({ device: this.device, format: this.format, alphaMode: 'premultiplied' });
        canvasOwners.set(this.canvas, this);
        return this.context.getCurrentTexture();
      } catch {
        this.scheduleRedraw(100);
        return null;
      }
    }
  }
}

/** Cached images cover the canvas plus this fraction on every side (pans re-use them). */
const IMAGE_MARGIN = 0.1;

interface ImageDraw {
  img: CacheImage | BakeImage;
  /** Quad matrix (canvas NDC). */
  m: Float32Array;
  tint: [number, number, number, number];
}
type ImageMarkerItem = StyleItem & { imageDraw: ImageDraw };

function imageMarker(layerIndex: number, imageDraw: ImageDraw): OrderedItem {
  const item = {
    strokeId: IMAGE_GROUP, seed: 0, layerIndex, sampleOffset: 0, sampleCount: 0, length: 0, meanWidth: 0, meanDensity: 0,
    style: { type: IMAGE_GROUP }, lookId: '', model: new Float32Array(16), imageDraw,
  } as ImageMarkerItem;
  return { type: IMAGE_GROUP, blend: 'normal', item };
}

/** A frame view grown to a w x h image covering canvas NDC [-ex, ex] x [-ey, ey] (cached images with a margin). */
function marginView(fv: { vp: ViewProjection; size: FrameSize }, ex: number, ey: number, w: number, h: number): { vp: ViewProjection; size: FrameSize } {
  const proj = mat4.multiply(mat4.create(), mat4.fromScaling(mat4.create(), [1 / ex, 1 / ey, 1]), fv.vp.proj);
  const viewProj = mat4.multiply(mat4.create(), proj, fv.vp.view);
  return { vp: { ...fv.vp, proj, viewProj, invViewProj: mat4.invert(mat4.create(), viewProj) ?? mat4.create() }, size: { ...fv.size, canvasW: w, canvasH: h } };
}

/** Canvas-NDC matrix from an image's 2D view to the current one: cur * inverse(img). */
function viewDelta(cur: Float32Array, img: Float32Array): mat4 {
  const inv = mat4.invert(mat4.create(), img as unknown as mat4) ?? mat4.create();
  return mat4.multiply(mat4.create(), cur as unknown as mat4, inv);
}

/** How render clip images are made this frame. `sub`: inside a sub-frame (motion blur) or history render. */
interface ClipImageMode {
  final: boolean;
  sub: boolean;
  lod: number;
}

/** Pick data of a render clip's card: two triangles over the quad [-1, 1]^2 (model = the card matrix). */
const CARD_SAMPLES = (() => {
  const d = new Float32Array(6 * SAMPLE_FLOATS);
  [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(([x, y], i) => {
    d[i * SAMPLE_FLOATS + S_POS] = x;
    d[i * SAMPLE_FLOATS + S_POS + 1] = y;
  });
  return d;
})();

function clipPick(c: ClipSource, strokeId: Id): NonNullable<PickCandidate['clip']> {
  return { clipId: c.clipId, layerId: c.layerId, compId: c.compId, strokeId };
}

/** Opacity a layer composites with in an evaluated scene (a comp layer: its clip's), as a key string. */
function layerOpacityKey(scene: EvaluatedScene, li: number): string {
  const c = scene.clips?.find((x) => x.layerIndex === li);
  return String(c ? c.opacity : scene.layers?.[li]?.opacity ?? 1);
}

/** Pixel hash helper for tests and tools (FNV-1a over RGBA bytes). */
export { hashBytes };
