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

export function createLayer(name: string, frames: number): Layer {
  return { id: newId('L'), name, visible: true, opacity: 1, drawings: [{ id: newId('d'), start: 0, length: frames, strokes: [] }] };
}

export function createDocument(opts: { width?: number; height?: number; fps?: number; frames?: number } = {}): PDDocument {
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
    layers: [createLayer('Layer 1', frames)],
    strokes: [],
    looks: [dust, plain],
    curves: [even, centre],
    tracks: [],
    assets: [],
    fields: [],
    buffers: [],
  };
}

/** The drawing shown on a layer at a frame (start <= frame < start + length). */
export function drawingAt(layer: Layer, frame: number) {
  return layer.drawings.find((d) => frame >= d.start && frame < d.start + d.length);
}

/** First camera node, the render camera by convention. */
export function findRenderCamera(doc: PDDocument): CameraNode | undefined {
  return doc.nodes.find((n) => n.type === 'camera') as CameraNode | undefined;
}

/** First plane surface, the Home Plane by convention. */
export function findHomePlane(doc: PDDocument): SurfaceNode | undefined {
  return doc.nodes.find((n) => n.type === 'surface') as SurfaceNode | undefined;
}
