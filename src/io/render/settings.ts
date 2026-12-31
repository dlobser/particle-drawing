/**
 * Render job settings (spec "export" > Render settings) and the pure helpers that turn them into
 * frame lists, output sizes, sample times and file names.
 */
import type { PDDocument } from '../../core/types';
import { isSimpleMode } from '../../core/simpleMode';
import { readParam } from '../../core/properties/resolve';
import { MAX_PASSES, readAccumulation, type AccumulationSettings } from '../../engine/accumulate/settings';
import type { RenderOptions } from '../../engine/engine';
import type { VideoCodec, VideoQuality } from '../ffmpeg';
import { DEFAULT_NAME_TEMPLATE, formatName, safeFilePart } from '../naming';

export type RangeMode = 'all' | 'inout' | 'custom' | 'current';
export type ResolutionMode = 'project' | 'preset' | 'percent' | 'custom';
export type ImageFormat = 'png8' | 'png16' | 'jpg' | 'webp';
export type PassId = 'beauty' | 'alpha' | 'depth' | 'strokeId' | 'layers';
export type OutputMode = 'frames' | 'video' | 'frames+video';
export type VideoRoute = 'auto' | 'webcodecs' | 'ffmpeg';

export interface RenderSettings {
  name: string;
  range: RangeMode;
  customStart: number;
  customEnd: number;
  step: number;
  resolution: ResolutionMode;
  preset: string;
  percent: number;
  customWidth: number;
  customHeight: number;
  format: ImageFormat;
  /** JPG / WebP quality 0..1. */
  quality: number;
  alpha: 'straight' | 'premultiplied';
  background: boolean;
  /** Dot density multiplier (passed to the engine as `densityScale`; honoured only if the engine supports it). */
  density: number;
  /** Supersampling factor per axis, 1..4. */
  supersample: number;
  /** Ribbon tessellation multiplier (passed as `tessellation`; honoured only if the engine supports it). */
  tessellation: number;
  /**
   * Unused (kept so saved panel settings still load): accumulation passes come from the project
   * (Quality panel, `settings.accumulation.passes`), see `engineAccumulation`.
   */
  passes?: number;
  motionBlur: boolean;
  /** Degrees, 0..360. */
  shutterAngle: number;
  subframes: number;
  renderPasses: PassId[];
  template: string;
  /** Camera node id, or '' for the active render camera (cuts). */
  camera: string;
  output: OutputMode;
  videoRoute: VideoRoute;
  codec: VideoCodec;
  videoQuality: VideoQuality;
  audio: boolean;
  /** Viewport-quality quick video. */
  playblast?: boolean;
  /** Comp to render (core/comps; e.g. `doc.mainComp`). Unset = the open comp. */
  comp?: string;
}

export const RESOLUTION_PRESETS: { id: string; label: string; w: number; h: number }[] = [
  { id: 'hd720', label: 'HD 1280×720', w: 1280, h: 720 },
  { id: 'hd1080', label: 'HD 1920×1080', w: 1920, h: 1080 },
  { id: 'uhd', label: 'UHD 3840×2160', w: 3840, h: 2160 },
  { id: 'square1080', label: 'Square 1080×1080', w: 1080, h: 1080 },
  { id: 'vertical1080', label: 'Vertical 1080×1920', w: 1080, h: 1920 },
  { id: 'dci4k', label: 'DCI 4K 4096×2160', w: 4096, h: 2160 },
];

export function defaultRenderSettings(doc?: PDDocument): RenderSettings {
  return {
    /** Job / output folder name; '' = the project name. */
    name: '',
    range: 'all',
    customStart: 0,
    customEnd: Math.max(0, (doc?.settings.frames ?? 24) - 1),
    step: 1,
    resolution: 'project',
    preset: 'hd1080',
    percent: 100,
    customWidth: doc?.settings.width ?? 1920,
    customHeight: doc?.settings.height ?? 1080,
    format: 'png8',
    quality: 0.92,
    alpha: 'straight',
    background: false,
    density: 1,
    supersample: 1,
    tessellation: 1,
    motionBlur: false,
    shutterAngle: 180,
    subframes: 4,
    renderPasses: ['beauty'],
    template: DEFAULT_NAME_TEMPLATE,
    camera: '',
    output: 'frames',
    videoRoute: 'auto',
    codec: 'h264',
    videoQuality: 'high',
    audio: true,
  };
}

export function playblastSettings(doc: PDDocument, frame: number): RenderSettings {
  return {
    ...defaultRenderSettings(doc),
    name: `${safeFilePart(String(doc.settings.name ?? 'shot'))}_playblast`,
    resolution: 'percent',
    percent: 50,
    background: true,
    output: 'video',
    videoRoute: 'webcodecs',
    videoQuality: 'draft',
    playblast: true,
    customStart: frame,
  };
}

/** Frame numbers to render (integers, ascending). `current` is the editor's frame. */
export function frameList(s: Pick<RenderSettings, 'range' | 'customStart' | 'customEnd' | 'step'>, doc: PDDocument, current = 0): number[] {
  const total = Math.max(1, Math.floor(doc.settings.frames));
  let a = 0, b = total - 1;
  if (s.range === 'current') return [Math.floor(current)];
  if (s.range === 'inout') {
    const i = doc.settings.rangeIn, o = doc.settings.rangeOut;
    if (typeof i === 'number') a = i;
    if (typeof o === 'number') b = o;
  } else if (s.range === 'custom') {
    a = Math.floor(s.customStart);
    b = Math.floor(s.customEnd);
  }
  if (b < a) [a, b] = [b, a];
  const step = Math.max(1, Math.floor(s.step || 1));
  const out: number[] = [];
  for (let f = a; f <= b; f += step) out.push(f);
  return out;
}

/** Output size in pixels. */
export function outputSize(s: RenderSettings, doc: PDDocument): { width: number; height: number } {
  const W = doc.settings.width, H = doc.settings.height;
  let w = W, h = H;
  if (s.resolution === 'preset') {
    const p = RESOLUTION_PRESETS.find((x) => x.id === s.preset);
    if (p) [w, h] = [p.w, p.h];
  } else if (s.resolution === 'percent') {
    w = (W * s.percent) / 100;
    h = (H * s.percent) / 100;
  } else if (s.resolution === 'custom') {
    w = s.customWidth;
    h = s.customHeight;
  }
  return { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) };
}

/**
 * Sample times for one output frame: sub-frames across the shutter (centred on the frame),
 * each rendered with every accumulation pass seed. Deterministic: time = frame (+ sub-frame offset),
 * never the wall clock.
 */
export function sampleTimes(frame: number, s: Pick<RenderSettings, 'motionBlur' | 'shutterAngle' | 'subframes'> & { passes: number }): { time: number; passSeed: number }[] {
  const subs = s.motionBlur ? Math.max(1, Math.floor(s.subframes)) : 1;
  const open = s.motionBlur ? Math.min(360, Math.max(0, s.shutterAngle)) / 360 : 0;
  const passes = Math.max(1, Math.min(4096, Math.floor(s.passes)));
  const out: { time: number; passSeed: number }[] = [];
  for (let i = 0; i < subs; i++) {
    const offset = subs > 1 ? open * ((i + 0.5) / subs - 0.5) : 0;
    for (let p = 0; p < passes; p++) out.push({ time: frame + offset, passSeed: p });
  }
  return out;
}

/**
 * One engine render per output frame with the engine's native accumulation. The passes are the
 * project's (Quality panel > Accumulation passes, `settings.accumulation.passes`): the same number the
 * progressive viewport converges to, so a render is the viewport's converged picture. Combine mode,
 * compensation, dot size scale, jitter and the project's own "spread across shutter" come from the
 * project too (the engine reads them; nothing here overrides them).
 *
 * Render motion blur (this panel) multiplies the passes by the sub-frames and spreads them over the
 * shutter angle. The engine puts pass k at `time + shutter x k / N`, so the base time is shifted to
 * centre the samples on the frame: pass k lands at frame + shutter x ((k + 0.5) / N - 0.5), the same
 * sub-frame times as `sampleTimes`.
 */
export function engineAccumulation(
  frame: number, s: Pick<RenderSettings, 'motionBlur' | 'shutterAngle' | 'subframes'>, projectPasses: number,
): { time: number; accumulation: Partial<AccumulationSettings> & { passes: number } } {
  const passes = Math.max(1, Math.min(MAX_PASSES, Math.floor(projectPasses) || 1));
  const subs = s.motionBlur ? Math.max(1, Math.floor(s.subframes)) : 1;
  const open = s.motionBlur ? Math.min(360, Math.max(0, s.shutterAngle)) / 360 : 0;
  if (!(open > 0) || subs * passes <= 1) return { time: frame, accumulation: { passes } };
  const N = Math.min(MAX_PASSES, subs * passes);
  return { time: frame + open * (0.5 / N - 0.5), accumulation: { passes: N, spreadShutter: true, shutter: open } };
}

/**
 * Engine options of a file render (everything but target / view / aux): a final render (full dot count x
 * Final quality, no level of detail, no ghosts, bakes only when the project says so) with the project's
 * accumulation, the panel's quality multipliers, and every effect on (depth effects, forces, smears,
 * fluid, echo, symmetry are document data: nothing here may switch them off). Simple mode (core/simpleMode.ts)
 * is document data too: the render follows it (one pass, no motion blur, no dynamic effects; the engine
 * applies the rest), so a render matches the viewport.
 */
export function fileRenderOptions(frame: number, s: RenderSettings, doc: PDDocument): { time: number; options: RenderOptions } {
  const simple = isSimpleMode(doc.settings);
  const acc = readAccumulation(doc.settings);
  const { time, accumulation } = simple ? engineAccumulation(frame, { ...s, motionBlur: false }, 1) : engineAccumulation(frame, s, acc.passes);
  return {
    time,
    options: {
      accumulation, clearColor: [0, 0, 0, 0], ghosts: false, final: true, lod: false, imageCache: false,
      densityScale: s.density, tessellation: s.tessellation,
    },
  };
}

/** What a render will use, for the Render panel. */
export function renderSummary(s: RenderSettings, doc: PDDocument): {
  passes: number; enginePasses: number; combine: string; compensate: boolean; dof: boolean; depth: boolean; width: number; height: number; supersample: number; quality: number;
} {
  const simple = isSimpleMode(doc.settings);
  const acc = readAccumulation(doc.settings);
  if (simple) acc.passes = 1;
  const { accumulation } = simple ? engineAccumulation(0, { ...s, motionBlur: false }, 1) : engineAccumulation(0, s, acc.passes);
  const S = doc.settings as unknown as Record<string, unknown>;
  const depth = !simple && readParam<boolean>(S, 'settings', 'depth.enabled') === true;
  const { width, height } = outputSize(s, doc);
  return {
    passes: acc.passes, enginePasses: accumulation.passes, combine: acc.combine, compensate: acc.compensate,
    depth, dof: depth && readParam<boolean>(S, 'settings', 'depth.dof.enabled') === true, width, height,
    supersample: Math.max(1, Math.min(4, Math.floor(s.supersample))), quality: Math.max(0.01, Number(readParam(S, 'settings', 'render.quality') ?? 1)),
  };
}

export function extensionFor(f: ImageFormat): string {
  return f === 'jpg' ? 'jpg' : f === 'webp' ? 'webp' : 'png';
}

export function frameFileName(s: RenderSettings, vars: { project: string; camera: string; pass: string; frame: number }): string {
  return formatName(s.template || DEFAULT_NAME_TEMPLATE, { ...vars, ext: extensionFor(s.format) });
}
