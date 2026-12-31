/**
 * Ribbon line style (spec "ribbons"): a strip of geometry with a texture laid along it.
 * CPU: stations per item (ribbonPlan.ts: perSpan / adaptive / spacing x global detail, exact reveal
 * ends, texture U integrals), cached per stroke bake version. GPU: a compute pass evaluates every
 * station from the baked samples in view space, then one instanced draw per draw group builds the
 * strip, joins and caps in the vertex stage (ribbonShader.ts).
 */
import { readParam } from '../../core/properties/resolve';
import type { LookStyle } from '../../core/types';
import { BackgroundComputePipeline, GrowableBuffer, PipelineSet, STROKE_REC_WORDS, uploadRecords, writeStrokeRec } from '../gpu/records';
import { runsByGroup } from '../passes/drawList';
import { anchorFractions, buildStations, liveStations, pointIndexU, revealRange, widthRelativeU, type TessMode } from './ribbonPlan';
import { ribbonComputeShader, ribbonModifierApply, ribbonRenderShader } from './ribbonShader';
import { registerRenderStyle, type FrameInfo, type GpuShared, type StyleItem, type StyleRenderer } from './registry';

const OWNER = 'style:ribbon';
export const RLOOK_WORDS = 28;
const STATION_IN_WORDS = 4;
const STATION_OUT_BYTES = 64;
const JOINS = ['miter', 'round', 'bevel'];
const CAPS = ['butt', 'round', 'square', 'tapered'];
const TILING = ['even', 'widthRelative', 'byPoints', 'stretch', 'headLocked'];
/** Vertices per piece: quad (6) + join or end cap (24) + start cap (24). */
export const RIBBON_VERTS = 54;
export const TUBE_MAX_SIDES = 64;

/** Sides around a tube piece: the Look's sides x tessellation detail, 3..64. */
export function tubeSides(sides: number, detail: number): number {
  const n = Math.round(Math.max(3, Number(sides) || 12) * Math.max(0.1, Number(detail) || 1));
  return Math.min(TUBE_MAX_SIDES, Math.max(3, n));
}

/**
 * Vertices per piece of a tube (Tube depth > 0): N side quads (6N) + end cap fan (3N) + start cap fan (3N).
 * Unused vertices collapse, so a draw group uses the largest count of its items.
 */
export function tubeVerts(sides: number): number {
  return 12 * sides;
}

/** Global ribbon tessellation multiplier: settings ribbon.detail x the render's tessellation. */
export function ribbonDetail(frame: FrameInfo | undefined): number {
  return Number(readParam<number>((frame?.scene.settings ?? {}) as Record<string, unknown>, 'settings', 'ribbon.detail') ?? 1) * (frame?.tessellation ?? 1);
}

interface CachedStations {
  key: string;
  s: number[];
  texU: number[];
}

export function packRibbonLook(f32: Float32Array, u32: Uint32Array, index: number, style: LookStyle, tex: { layer: number; aspect: number }, detail = 1): void {
  const p = (path: string) => Number(readParam<number>(style, OWNER, path));
  const e = <T>(path: string) => readParam<T>(style, OWNER, path);
  const o = index * RLOOK_WORDS;
  f32[o] = p('widthScale');
  f32[o + 1] = p('opacity');
  u32[o + 2] = e<string>('facing') === 'camera' ? 1 : 0;
  u32[o + 3] = Math.max(0, JOINS.indexOf(e<string>('join')));
  f32[o + 4] = Math.max(1, p('miterLimit'));
  u32[o + 5] = Math.max(0, CAPS.indexOf(e<string>('capStart')));
  u32[o + 6] = Math.max(0, CAPS.indexOf(e<string>('capEnd')));
  f32[o + 7] = p('taper');
  u32[o + 8] = Math.max(0, TILING.indexOf(e<string>('tiling')));
  f32[o + 9] = Math.max(0.01, p('tileLength'));
  f32[o + 10] = Math.max(0.001, p('tileScale'));
  f32[o + 11] = Math.max(0.001, p('pointsPerTile'));
  f32[o + 12] = p('uOffset');
  f32[o + 13] = p('uScroll');
  u32[o + 14] = e<boolean>('vMirror') ? 1 : 0;
  u32[o + 15] = e<string>('filter') === 'nearest' ? 1 : 0;
  f32[o + 16] = Math.min(1, Math.max(0, p('sliceStart')));
  f32[o + 17] = Math.min(1, Math.max(f32[o + 16], p('sliceEnd')));
  u32[o + 18] = Math.max(1, Math.floor(p('flipbook.cols')));
  u32[o + 19] = Math.max(1, Math.floor(p('flipbook.rows')));
  f32[o + 20] = p('flipbook.fps');
  f32[o + 21] = p('dashSoftness');
  u32[o + 22] = e<boolean>('dashRestart') ? 1 : 0;
  u32[o + 23] = tex.layer;
  f32[o + 24] = tex.aspect;
  f32[o + 25] = Math.max(0, p('wobble') || 0);
  f32[o + 26] = Math.max(0, p('depth') || 0);
  u32[o + 27] = tubeSides(p('sides'), detail);
}

class RibbonRenderer implements StyleRenderer {
  private pipelines: PipelineSet;
  /** Tubes: faces turned away from the eye first, then those towards it, so a tube reads as solid without depth writes. */
  private tubeBack: PipelineSet;
  private tubeFront: PipelineSet;
  private stationPipeline: BackgroundComputePipeline;
  private records: GrowableBuffer;
  private looks: GrowableBuffer;
  private stationsIn: GrowableBuffer;
  private stationsOut: GrowableBuffer;
  private rx: GrowableBuffer;
  private renderLayout: GPUBindGroupLayout;
  private computeLayout: GPUBindGroupLayout;
  private texLayout: GPUBindGroupLayout;
  private renderBind: GPUBindGroup | null = null;
  private computeBind: GPUBindGroup | null = null;
  private texBind: GPUBindGroup | null = null;
  private texView: GPUTextureView | null = null;
  private runs = new Map<number, { first: number; count: number; blend: string; verts: number }>();
  private total = 0;
  private stationCount = 0;
  private cache = new Map<string, CachedStations>();
  private cacheUsed = new Set<string>();

  constructor(private gpu: GpuShared) {
    const { device } = gpu;
    const V = GPUShaderStage.VERTEX, Fr = GPUShaderStage.FRAGMENT, C = GPUShaderStage.COMPUTE;
    this.records = new GrowableBuffer(device, 'ribbon records', 128 * 64);
    this.looks = new GrowableBuffer(device, 'ribbon looks', RLOOK_WORDS * 4 * 16);
    this.stationsIn = new GrowableBuffer(device, 'ribbon stations in', 16 * 1024);
    this.stationsOut = new GrowableBuffer(device, 'ribbon stations', STATION_OUT_BYTES * 1024);
    this.rx = new GrowableBuffer(device, 'ribbon ranges', 16 * 64);
    this.computeLayout = device.createBindGroupLayout({
      label: 'ribbon compute group 1',
      entries: [
        { binding: 0, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: C, buffer: { type: 'storage' } },
      ],
    });
    this.renderLayout = device.createBindGroupLayout({
      label: 'ribbon group 1',
      entries: [
        { binding: 0, visibility: V | Fr, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: V | Fr, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: V, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: Fr, buffer: { type: 'read-only-storage' } },
      ],
    });
    this.texLayout = device.createBindGroupLayout({
      label: 'ribbon textures',
      entries: [
        { binding: 0, visibility: Fr, texture: { viewDimension: '2d-array' } },
        { binding: 1, visibility: Fr, sampler: { type: 'filtering' } },
        { binding: 2, visibility: Fr, sampler: { type: 'filtering' } },
      ],
    });
    const cmod = device.createShaderModule({
      label: 'ribbon stations',
      code: ribbonComputeShader(gpu.commonWgsl, gpu.modifierWgsl.code, ribbonModifierApply(gpu.modifierWgsl.apply)),
    });
    // carries every modifier, so it compiles slowly: in the background (ribbons draw once it is ready)
    this.stationPipeline = new BackgroundComputePipeline(device, {
      label: 'ribbon stations',
      layout: device.createPipelineLayout({ bindGroupLayouts: [gpu.frameLayout, this.computeLayout] }),
      compute: { module: cmod, entryPoint: 'main' },
    }, () => gpu.shadersReady?.());
    const rmod = device.createShaderModule({ label: 'ribbon', code: ribbonRenderShader(gpu.commonWgsl) });
    const rlayout = device.createPipelineLayout({ bindGroupLayouts: [gpu.frameLayout, this.renderLayout, this.texLayout] });
    this.pipelines = new PipelineSet(device, 'ribbon', rlayout, rmod);
    this.tubeBack = new PipelineSet(device, 'tube far side', rlayout, rmod, { constants: { TUBE_PASS: 1 } });
    this.tubeFront = new PipelineSet(device, 'tube near side', rlayout, rmod, { constants: { TUBE_PASS: 2 } });
  }

  private stationsFor(item: StyleItem, style: LookStyle, frame: FrameInfo | undefined): CachedStations {
    const p = <T>(path: string) => readParam<T>(style, OWNER, path);
    const detail = ribbonDetail(frame);
    const tess = { mode: p<TessMode>('tess.mode'), perSpan: Number(p('tess.perSpan')), tolerancePx: Number(p('tess.tolerance')), spacing: Number(p('tess.spacing')), detail };
    // units per canvas px at the stroke origin (adaptive tolerance)
    let upp = 1;
    const vp = frame?.vp;
    if (vp) {
      const m = item.model as Float32Array;
      const v = vp.view as Float32Array;
      const z = v[2] * m[12] + v[6] * m[13] + v[10] * m[14] + v[14];
      const ortho = vp.camera.projection === 'orthographic';
      upp = (ortho ? 1 : Math.max(1e-3, -z)) / Math.max(1e-6, vp.pxScale);
    }
    const stroke = item.stroke;
    const reveal = stroke && stroke.reveal !== undefined ? {
      head: readParam(stroke as unknown as Record<string, unknown>, 'stroke', 'reveal.head'),
      mode: readParam(stroke as unknown as Record<string, unknown>, 'stroke', 'reveal.mode'),
      segLength: readParam(stroke as unknown as Record<string, unknown>, 'stroke', 'reveal.segLength'),
      absolute: readParam(stroke as unknown as Record<string, unknown>, 'stroke', 'reveal.absolute'),
      direction: readParam(stroke as unknown as Record<string, unknown>, 'stroke', 'reveal.direction'),
    } : undefined;
    const range = revealRange(reveal, item.length);
    const tiling = p<string>('tiling');
    const key = [
      item.bakeVersion ?? -1, item.sampleCount, item.length.toFixed(4), tess.mode, tess.perSpan, tess.tolerancePx, tess.spacing, detail,
      tess.mode === 'adaptive' ? Math.round(Math.log2(upp) * 4) : 0, range[0].toFixed(3), range[1].toFixed(3), tiling,
    ].join('|');
    const ck = `${item.strokeId}|${item.lookId}|${item.sampleOffset}`;
    this.cacheUsed.add(ck);
    const hit = this.cache.get(ck);
    if (hit && hit.key === key && item.strokeId !== '__live__') return hit;
    const anchors = stroke?.curve ? anchorFractions(stroke.curve) : undefined;
    // the live stroke grows under the pen: stations on its fixed sample grid never move (no re-tessellation jiggle)
    const s = item.strokeId === '__live__'
      ? liveStations(item.length, item.sampleCount, Math.max(1, Math.round((2 * upp) / Math.max(1e-6, item.length / Math.max(1, item.sampleCount - 1)))))
      : buildStations({ length: item.length, data: item.bakedData, count: item.sampleCount, anchors, tess, unitsPerPx: upp, range });
    let texU: number[];
    if (tiling === 'widthRelative' && item.bakedData) texU = widthRelativeU(item.bakedData, item.sampleCount, item.length, s);
    else if (tiling === 'byPoints') texU = anchors ? pointIndexU(anchors, item.length, s) : s.map((x) => x / Math.max(1e-6, Number(p('tileLength'))));
    else texU = s.map(() => 0);
    const c = { key, s, texU };
    this.cache.set(ck, c);
    return c;
  }

  prepare(items: StyleItem[], frame?: FrameInfo): void {
    const n = Math.max(1, items.length);
    const recF = new Float32Array(n * STROKE_REC_WORDS);
    const recU = new Uint32Array(recF.buffer);
    const rxF = new Float32Array(n * 4);
    const styleIndex = new Map<LookStyle, number>();
    const styles: LookStyle[] = [];
    const counts: number[] = [];
    const stationLists: CachedStations[] = [];
    let first = 0;
    let stations = 0;
    this.cacheUsed.clear();
    items.forEach((item, idx) => {
      let pi = styleIndex.get(item.style);
      if (pi === undefined) {
        pi = styles.length;
        styleIndex.set(item.style, pi);
        styles.push(item.style);
      }
      const st = item.sampleCount > 1 && item.meanWidth > 0 ? this.stationsFor(item, item.style, frame) : { key: '', s: [], texU: [] };
      const pieces = st.s.length >= 2 && st.s[st.s.length - 1] > st.s[0] ? st.s.length - 1 : 0;
      writeStrokeRec(recF, recU, idx, item, pi, 0, first, pieces);
      const o = idx * STROKE_REC_WORDS;
      recU[o + 26] = stations; // pad2: station offset
      recU[o + 27] = st.s.length; // pad3: station count
      rxF[idx * 4] = st.s[0] ?? 0;
      rxF[idx * 4 + 1] = st.s[st.s.length - 1] ?? 0;
      stationLists.push(st);
      counts.push(pieces);
      first += pieces;
      stations += st.s.length;
    });
    for (const k of this.cache.keys()) if (!this.cacheUsed.has(k)) this.cache.delete(k);
    this.total = first;
    this.stationCount = stations;
    this.runs = new Map();
    const detail = ribbonDetail(frame);
    // vertices per piece of each draw group: 54 for flat ribbons, 12 x sides when it holds a tube
    const vertsOf = (style: LookStyle) =>
      Number(readParam<number>(style, OWNER, 'depth')) > 0 ? Math.max(RIBBON_VERTS, tubeVerts(tubeSides(Number(readParam<number>(style, OWNER, 'sides')), detail))) : RIBBON_VERTS;
    for (const [g, r] of runsByGroup(items, counts)) {
      let verts = RIBBON_VERTS;
      for (let i = r.item; i < items.length; i++) if ((items[i].group ?? -1) === g) verts = Math.max(verts, vertsOf(items[i].style));
      this.runs.set(g, { ...r, blend: readParam<string>(items[r.item].style, OWNER, 'blend') ?? 'normal', verts });
    }

    // stations in: s, texU, record, pad
    const sin = new ArrayBuffer(Math.max(1, stations) * STATION_IN_WORDS * 4);
    const sinF = new Float32Array(sin);
    const sinU = new Uint32Array(sin);
    if (!stations) sinU[2] = 0xffffffff;
    let w = 0;
    stationLists.forEach((st, idx) => {
      for (let i = 0; i < st.s.length; i++, w++) {
        sinF[w * 4] = st.s[i];
        sinF[w * 4 + 1] = st.texU[i] ?? 0;
        sinU[w * 4 + 2] = idx;
      }
    });

    const lookF = new Float32Array(Math.max(1, styles.length) * RLOOK_WORDS);
    const lookU = new Uint32Array(lookF.buffer);
    styles.forEach((s, i) => packRibbonLook(lookF, lookU, i, s, this.gpu.ribbonTexture(readParam<string>(s, OWNER, 'texture')), detail));

    const device = this.gpu.device;
    let rebind = !this.renderBind;
    rebind = this.records.ensure(recF.byteLength) || rebind;
    rebind = this.looks.ensure(lookF.byteLength) || rebind;
    rebind = this.stationsIn.ensure(sin.byteLength) || rebind;
    rebind = this.stationsOut.ensure(Math.max(1, stations) * STATION_OUT_BYTES) || rebind;
    rebind = this.rx.ensure(rxF.byteLength) || rebind;
    if (rebind) {
      this.renderBind = device.createBindGroup({
        layout: this.renderLayout,
        entries: [
          { binding: 0, resource: { buffer: this.records.buffer } },
          { binding: 1, resource: { buffer: this.looks.buffer } },
          { binding: 2, resource: { buffer: this.stationsOut.buffer } },
          { binding: 3, resource: { buffer: this.rx.buffer } },
        ],
      });
      this.computeBind = device.createBindGroup({
        layout: this.computeLayout,
        entries: [
          { binding: 0, resource: { buffer: this.records.buffer } },
          { binding: 1, resource: { buffer: this.looks.buffer } },
          { binding: 2, resource: { buffer: this.stationsIn.buffer, size: Math.max(1, stations) * STATION_IN_WORDS * 4 } },
          { binding: 3, resource: { buffer: this.stationsOut.buffer } },
        ],
      });
    } else if (this.computeBind) {
      // the input binding is sized to this frame's stations (arrayLength bounds the compute)
      this.computeBind = device.createBindGroup({
        layout: this.computeLayout,
        entries: [
          { binding: 0, resource: { buffer: this.records.buffer } },
          { binding: 1, resource: { buffer: this.looks.buffer } },
          { binding: 2, resource: { buffer: this.stationsIn.buffer, size: Math.max(1, stations) * STATION_IN_WORDS * 4 } },
          { binding: 3, resource: { buffer: this.stationsOut.buffer } },
        ],
      });
    }
    const tex = this.gpu.ribbonTextures();
    if (tex.view !== this.texView) {
      this.texView = tex.view;
      this.texBind = device.createBindGroup({
        layout: this.texLayout,
        entries: [
          { binding: 0, resource: tex.view },
          { binding: 1, resource: tex.linear },
          { binding: 2, resource: tex.nearest },
        ],
      });
    }
    uploadRecords(device, this.records.buffer, recF, items.length);
    device.queue.writeBuffer(this.looks.buffer, 0, lookF);
    device.queue.writeBuffer(this.stationsIn.buffer, 0, sin);
    device.queue.writeBuffer(this.rx.buffer, 0, rxF);
  }

  compute(encoder: GPUCommandEncoder, frameBindGroup: GPUBindGroup): void {
    const pipeline = this.stationPipeline.pipeline;
    if (!this.stationCount || !this.computeBind || !pipeline) return;
    const pass = encoder.beginComputePass({ label: 'ribbon stations' });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, frameBindGroup);
    pass.setBindGroup(1, this.computeBind);
    pass.dispatchWorkgroups(Math.ceil(this.stationCount / 64));
    pass.end();
  }

  encodeGroup(pass: GPURenderPassEncoder, frameBindGroup: GPUBindGroup, group: number, format: GPUTextureFormat): void {
    const run = this.runs.get(group);
    if (!this.renderBind || !this.texBind || !run || run.count === 0 || !this.stationPipeline.pipeline) return;
    pass.setBindGroup(0, frameBindGroup);
    pass.setBindGroup(1, this.renderBind);
    pass.setBindGroup(2, this.texBind);
    if (run.verts === RIBBON_VERTS) {
      pass.setPipeline(this.pipelines.get(format, run.blend));
      pass.draw(RIBBON_VERTS, run.count, 0, run.first);
      return;
    }
    // a group with tubes: far side, then near side (each triangle is drawn exactly once)
    pass.setPipeline(this.tubeBack.get(format, run.blend));
    pass.draw(run.verts, run.count, 0, run.first);
    pass.setPipeline(this.tubeFront.get(format, run.blend));
    pass.draw(run.verts, run.count, 0, run.first);
  }

  instanceCount() {
    return this.total;
  }

  destroy() {
    for (const b of [this.records, this.looks, this.stationsIn, this.stationsOut, this.rx]) b.destroy();
  }
}

registerRenderStyle({ id: 'ribbon', label: 'Ribbon line', order: 30, kind: 'segments', createRenderer: (gpu) => new RibbonRenderer(gpu) });
