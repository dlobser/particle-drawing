/**
 * Imported 3D models as drawing surfaces. A mesh surface is a `surface` node with `shape: 'mesh'`
 * (so every surface feature - outliner Surfaces folder, active surface, gizmo, parenting, keys, Move To
 * Surface, Project Onto Surface, force / echo reach - works unchanged) plus the fields below. The
 * geometry lives in engine/scene/mesh; the original file is an asset in doc.assets referenced by id.
 * This file registers no node type of its own; it documents and creates the fields.
 */
import type { SceneNode } from '../types';

export interface MeshSurfaceNode extends SceneNode {
  type: 'surface';
  shape: 'mesh';
  mesh: {
    /** doc.assets id of the original model file (glTF / GLB / OBJ). */
    asset: string;
    /** Original file name (format detection on load). */
    file?: string;
    /** Mesh-local = (file space - center) * unitScale (about 1 local unit = 1 frame px). */
    center: [number, number, number];
    unitScale: number;
  };
  /** Pen hits float this many local units above the surface. */
  meshOffset?: number;
  /** Imported animation on the project timeline (keyable): clip index, start frame, speed, loop. */
  meshAnim?: { clip?: number; offset?: number; speed?: number; loop?: 'loop' | 'once' | 'pingpong' };
  /** Viewport display: wire | flat | texture | hidden. */
  meshDisplay?: string;
  /** Hide strokes behind the model (writes depth). */
  meshBlocker?: boolean;
  /** Draw the model in file renders too (as displayed). */
  meshRender?: boolean;
  meshColor?: [number, number, number, number];
}

export function meshSurfaceFields(asset: string, file: string, center: [number, number, number], unitScale: number): Partial<MeshSurfaceNode> {
  return {
    shape: 'mesh',
    mesh: { asset, file, center, unitScale },
    meshOffset: 1.5,
    meshDisplay: 'flat',
    meshBlocker: false,
    meshRender: false,
    meshColor: [0.62, 0.66, 0.72, 1],
  };
}
