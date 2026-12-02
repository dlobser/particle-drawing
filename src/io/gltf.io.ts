/**
 * Model files for mesh surfaces (File > Import model, drag-drop on the viewport): glTF / GLB / OBJ are
 * read into a project asset holding the original file (a .gltf with external .bin / images gets those
 * embedded as data: URIs so the asset is self-contained), plus the parsed MeshModel. FBX is refused with
 * a conversion notice (obj.io.ts). The asset goes to the package's assets/ folder like any other.
 */
import { newId } from '../core/ids';
import type { Asset } from '../core/types';
import { ModelLoadError } from '../engine/scene/mesh/gltf';
import { parseModelFile } from '../engine/scene/mesh/store';
import type { MeshModel } from '../engine/scene/mesh/types';
import { bytesToDataUrl } from './package/pdraw';
import { FBX_NOTICE, MODEL_EXTENSIONS, modelMime } from './obj.io';

export interface ModelFileResult {
  asset: Asset;
  model: MeshModel;
  name: string;
}

export interface NamedBytes {
  name: string;
  bytes: Uint8Array;
}

const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** True when a file name is a model we import (or FBX, which gets the notice). */
export function isModelFileName(name: string): boolean {
  const l = name.toLowerCase();
  return MODEL_EXTENSIONS.some((e) => l.endsWith(e)) || l.endsWith('.fbx');
}

/**
 * Read dropped / picked files: the first model file is the main one, the others resolve a .gltf's
 * external buffers and images by name. Throws ModelLoadError with a readable message.
 */
export function readModelFiles(files: NamedBytes[]): ModelFileResult {
  const main = files.find((f) => isModelFileName(f.name));
  if (!main) throw new ModelLoadError(`No model file (${MODEL_EXTENSIONS.join(', ')}) among ${files.map((f) => f.name).join(', ')}`);
  if (main.name.toLowerCase().endsWith('.fbx')) throw new ModelLoadError(FBX_NOTICE);
  const byName = new Map<string, Uint8Array>();
  for (const f of files) {
    byName.set(f.name, f.bytes);
    byName.set(baseName(f.name), f.bytes);
  }
  const resolve = (uri: string) => byName.get(uri) ?? byName.get(baseName(uri));
  const model = parseModelFile(main.bytes, main.name, resolve);
  let bytes = main.bytes;
  if (main.name.toLowerCase().endsWith('.gltf')) bytes = embedGltfResources(main.bytes, resolve);
  const mime = modelMime(main.name);
  const asset: Asset = { id: newId('a'), name: baseName(main.name), mime, dataUrl: bytesToDataUrl(bytes, mime), kind: 'model' };
  return { asset, model, name: baseName(main.name).replace(/\.[^.]+$/, '') };
}

/** .gltf JSON with external buffer / image uris rewritten as data: URIs. */
export function embedGltfResources(bytes: Uint8Array, resolve: (uri: string) => Uint8Array | undefined): Uint8Array {
  const json = JSON.parse(new TextDecoder().decode(bytes)) as { buffers?: { uri?: string }[]; images?: { uri?: string; mimeType?: string }[] };
  let changed = false;
  for (const b of json.buffers ?? []) {
    if (b.uri && !b.uri.startsWith('data:')) {
      const data = resolve(decodeURIComponent(b.uri)) ?? resolve(b.uri);
      if (data) {
        b.uri = bytesToDataUrl(data, 'application/octet-stream');
        changed = true;
      }
    }
  }
  for (const im of json.images ?? []) {
    if (im.uri && !im.uri.startsWith('data:')) {
      const data = resolve(decodeURIComponent(im.uri)) ?? resolve(im.uri);
      if (data) {
        im.uri = bytesToDataUrl(data, im.mimeType ?? (/\.jpe?g$/i.test(im.uri) ? 'image/jpeg' : 'image/png'));
        changed = true;
      }
    }
  }
  return changed ? new TextEncoder().encode(JSON.stringify(json)) : bytes;
}
