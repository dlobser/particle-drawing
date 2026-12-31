/** Factory for new documents and common default objects. */
import { PROFILE_PRESETS, cloneCurve } from '../curves/presets';
import { homePlaneDistance } from './camera';
import { newId } from './ids';
import { createNode } from './nodes';
import { applyDefaults } from './properties';
import {
  FORMAT_NAME,
  FORMAT_VERSION,
  type CameraNode,
  type CurveAsset,
  type Layer,
  type Look,
  type LookStyle,
  type PDDocument,
  type SurfaceNode,
} from './types';

export function createStyle(type: string, fields: Record<string, unknown> = {}): LookStyle {
  return applyDefaults(`style:${type}`, { type, ...fields }) as LookStyle;
}

/**
 * A layer with one drawing at frame 0 held for `exposure` frames (default: the whole project, kept
 * for library callers and tests). The editor makes new projects TVPaint style with exposure 1:
 * frames without a drawing are empty (see DECISIONS "Empty frames").
 */
export function createLayer(name: string, frames: number, exposure = frames): Layer {
  return { id: newId('L'), name, visible: true, opacity: 1, drawings: [{ id: newId('d'), start: 0, length: Math.max(1, Math.min(frames, exposure)), strokes: [] }] };
}

export function createDocument(opts: { width?: number; height?: number; fps?: number; frames?: number; exposure?: number } = {}): PDDocument {
  const width = opts.width ?? 1920;
  const height = opts.height ?? 1080;
  const frames = opts.frames ?? 240;

  const even: CurveAsset = { id: newId('crv'), name: 'Even', ...cloneCurve(PROFILE_PRESETS.even) };
  const centre: CurveAsset = { id: newId('crv'), name: 'Centre', ...cloneCurve(PROFILE_PRESETS.centre) };

  const dust: Look = {
    id: newId('lk'),
    name: 'Pencil Dust',
    styles: [createStyle('particles', { profileA: even.id, profileB: centre.id })],
  };
  const plain: Look = { id: newId('lk'), name: 'Plain Line', styles: [createStyle('line')] };

  const home = createNode<SurfaceNode>('surface', { name: 'Home Plane', shape: 'plane' });
  const focal = 35;
  const camera = createNode<CameraNode>('camera', { name: 'Render Camera', focalLength: focal });
  const comp = newId('cmp');
  camera.transform.t = [0, 0, Math.round(homePlaneDistance(focal, height) * 1000) / 1000];
  camera.focusDistance = camera.transform.t[2];

  return {
    format: FORMAT_NAME,
    version: FORMAT_VERSION,
    settings: {
      fps: opts.fps ?? 24,
      frames,
      width,
      height,
      background: [1, 1, 1, 1],
      unitsPerPixelAtHome: 1,
      defaultLook: dust.id,
      seed: 1,
    },
    nodes: [camera, home],
    layers: [createLayer('Layer 1', frames, opts.exposure)],
    strokes: [],
    looks: [dust, plain],
    curves: [even, centre],
    tracks: [],
    drivers: [],
    assets: [],
    fields: [],
    buffers: [],
    // one comp, open and main (core/comps): its content is the top level above
    comps: [{ id: comp, name: 'Main' }],
    openComp: comp,
    mainComp: comp,
  };
}

/** What a layer shows before its first / after its last drawing (TVPaint pre/post behaviour). */
export type LayerBehavior = 'none' | 'hold' | 'loop' | 'pingpong';

/**
 * The frame whose drawing a layer shows at `frame`: the frame itself inside the drawings' range,
 * else mapped by `layer.preBehavior` / `layer.postBehavior` (default 'none': nothing is shown).
 * Gaps between drawings stay empty whatever the behaviour.
 */
export function layerSourceFrame(layer: Layer, frame: number): number {
  const ds = layer.drawings;
  if (!ds.length) return frame;
  let first = Infinity, last = -Infinity;
  for (const d of ds) {
    if (d.start < first) first = d.start;
    if (d.start + d.length > last) last = d.start + d.length;
  }
  if (frame >= first && frame < last) return frame;
  const mode = (frame < first ? layer.preBehavior : layer.postBehavior) as LayerBehavior | undefined;
  const span = last - first;
  const mod = (a: number, n: number) => ((a % n) + n) % n;
  switch (mode) {
    case 'hold':
      return frame < first ? first : last - 1;
    case 'loop':
      return first + mod(frame - first, span);
    case 'pingpong': {
      if (span <= 1) return first;
      const period = 2 * span - 2;
      const k = mod(frame - first, period);
      return first + (k < span ? k : period - k);
    }
    default:
      return frame;
  }
}

/** The drawing shown on a layer at a frame (start <= f < start + length, f after pre/post behaviour). */
export function drawingAt(layer: Layer, frame: number) {
  const f = layerSourceFrame(layer, frame);
  return layer.drawings.find((d) => f >= d.start && f < d.start + d.length);
}

/** First camera node, the render camera by convention. */
export function findRenderCamera(doc: PDDocument): CameraNode | undefined {
  return doc.nodes.find((n) => n.type === 'camera') as CameraNode | undefined;
}

/** First plane surface, the Home Plane by convention. */
export function findHomePlane(doc: PDDocument): SurfaceNode | undefined {
  return doc.nodes.find((n) => n.type === 'surface') as SurfaceNode | undefined;
}
