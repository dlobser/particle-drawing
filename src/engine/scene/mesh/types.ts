/**
 * Imported 3D models as drawing surfaces (spec "space" > "Imported 3D objects as drawing surfaces").
 *
 * A model file (glTF / GLB / OBJ) is parsed into a MeshModel: the file's node hierarchy is kept for
 * evaluation (node animation, skins, morph targets) but the geometry is flattened into ONE vertex /
 * triangle list in "mesh-local" space = the file's scene space, recentred and scaled by the node's
 * `mesh.center` / `mesh.unitScale` (so 1 local unit is about 1 frame px at node scale 1). The surface
 * node's own transform (gizmo, keys, parents) sits on top of that like any other surface.
 *
 * Rest pose = the file evaluated without animation. Stroke points are stored in rest-pose mesh-local
 * space; deforming meshes move them through a triangle binding (binding.ts).
 */

/** One glTF node (or a synthetic root for OBJ). */
export interface MeshNodeDef {
  name: string;
  parent: number;
  /** Rest local transform: translation, rotation (quaternion x y z w), scale. */
  t: [number, number, number];
  r: [number, number, number, number];
  s: [number, number, number];
  /** Explicit matrix (column-major) instead of TRS; not animatable (glTF rule). */
  matrix?: Float64Array;
  /** Default morph weights of the mesh on this node (node.weights or mesh.weights). */
  weights?: number[];
}

/** A run of vertices from one glTF primitive placed by one node. */
export interface MeshPart {
  node: number;
  /** First vertex in the flattened arrays, and count. */
  vertexStart: number;
  vertexCount: number;
  /** Mesh-space attributes (before node / skin transform). */
  basePos: Float32Array;
  baseNrm: Float32Array;
  morphPos: Float32Array[];
  morphNrm: (Float32Array | null)[];
  /** Index into MeshModel.skins, or -1. */
  skin: number;
  /** 4 joint indices + 4 weights per vertex (skinned parts). */
  joints: Uint16Array | null;
  weights: Float32Array | null;
}

export interface MeshSkin {
  joints: number[];
  /** 16 floats per joint (column-major). */
  inverseBind: Float32Array;
}

export type AnimPath = 'translation' | 'rotation' | 'scale' | 'weights';

export interface AnimChannel {
  node: number;
  path: AnimPath;
  interp: 'LINEAR' | 'STEP' | 'CUBICSPLINE';
  times: Float32Array;
  /** Output values (CUBICSPLINE: in-tangent, value, out-tangent triplets). */
  values: Float32Array;
  /** Components per key (3, 4 or the morph target count). */
  width: number;
}

export interface AnimClip {
  name: string;
  /** Seconds. */
  duration: number;
  channels: AnimChannel[];
}

export interface MeshTexture {
  bytes: Uint8Array;
  mime: string;
}

export interface MeshModel {
  /** Source format ('gltf' | 'glb' | 'obj'). */
  format: string;
  nodes: MeshNodeDef[];
  parts: MeshPart[];
  skins: MeshSkin[];
  clips: AnimClip[];
  /** Triangles over the flattened vertices (3 per triangle). */
  indices: Uint32Array;
  /** Per flattened vertex, or null. */
  uvs: Float32Array | null;
  vertexCount: number;
  triangleCount: number;
  baseColor: [number, number, number, number];
  texture: MeshTexture | null;
  /** Things the loader skipped (unsupported extensions, non-triangle primitives ...). */
  warnings: string[];
  /** True when evaluation at some time can differ from the rest pose. */
  animated: boolean;
}

/** Evaluated vertex positions and normals in mesh-local space (after center / unitScale). */
export interface MeshPose {
  positions: Float32Array;
  normals: Float32Array;
}

/** Node fields of a mesh surface (`surface` node with `shape: 'mesh'`). */
export interface MeshSurfaceFields {
  shape: 'mesh';
  mesh: {
    /** Asset id of the original file in doc.assets. */
    asset: string;
    /** Original file name. */
    file?: string;
    /** Mesh-local = (file space - center) * unitScale. */
    center: [number, number, number];
    unitScale: number;
  };
}

export const MESH_SHAPE = 'mesh';
