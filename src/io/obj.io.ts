/**
 * Model file types for mesh surfaces (gltf.io.ts reads them). OBJ is parsed by engine/scene/mesh/obj.ts.
 * FBX is a documented stub: the importer refuses it with instructions to convert to glTF.
 */
export const MODEL_EXTENSIONS = ['.glb', '.gltf', '.obj'];

/** Accept string for file pickers (FBX included so the user gets the conversion notice). */
export const MODEL_ACCEPT = '.glb,.gltf,.obj,.fbx,.bin,.png,.jpg,.jpeg';

export const FBX_NOTICE =
  'FBX is not supported directly. Convert it to glTF first: Blender (File > Import > FBX, then File > Export > glTF 2.0 as .glb), or the FBX2glTF command-line tool, then import the .glb.';

export function modelMime(name: string): string {
  const l = name.toLowerCase();
  if (l.endsWith('.glb')) return 'model/gltf-binary';
  if (l.endsWith('.gltf')) return 'model/gltf+json';
  if (l.endsWith('.obj')) return 'model/obj';
  return 'application/octet-stream';
}
