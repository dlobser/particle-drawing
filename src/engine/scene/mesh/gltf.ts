/**
 * A focused glTF 2.0 / GLB loader (no three.js): triangle meshes, node hierarchy, node animation,
 * skins, morph targets, KHR_mesh_quantization (normalised integer attributes) and one base colour
 * (factor + texture of the first textured material). Draco / meshopt compression are reported as
 * unsupported (convert with gltf-transform or Blender); other extensions are ignored with a warning.
 */
import type { AnimChannel, AnimClip, AnimPath, MeshModel, MeshNodeDef, MeshPart, MeshSkin, MeshTexture } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export class ModelLoadError extends Error {}

const SUPPORTED_EXT = new Set(['KHR_mesh_quantization', 'KHR_materials_emissive_strength', 'KHR_texture_transform', 'KHR_materials_unlit']);
const COMPRESSION_EXT = new Set(['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression']);

/** External files of a .gltf (buffers / images by relative uri). */
export type GltfResolver = (uri: string) => Uint8Array | undefined;

const dec = new TextDecoder();

/** Parse GLB bytes or .gltf JSON bytes. */
export function parseGltf(bytes: Uint8Array, resolve: GltfResolver = () => undefined): MeshModel {
  let json: Json;
  let bin: Uint8Array | undefined;
  let format = 'gltf';
  if (bytes.length >= 12 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) {
    format = 'glb';
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const version = dv.getUint32(4, true);
    if (version !== 2) throw new ModelLoadError(`GLB version ${version} is not supported (glTF 2.0 only)`);
    const total = Math.min(dv.getUint32(8, true), bytes.length);
    let o = 12;
    while (o + 8 <= total) {
      const len = dv.getUint32(o, true);
      const type = dv.getUint32(o + 4, true);
      const chunk = bytes.subarray(o + 8, o + 8 + len);
      if (type === 0x4e4f534a) json = JSON.parse(dec.decode(chunk));
      else if (type === 0x004e4942) bin = chunk;
      o += 8 + len + ((4 - (len % 4)) % 4);
    }
    if (!json) throw new ModelLoadError('GLB has no JSON chunk');
  } else {
    try {
      json = JSON.parse(dec.decode(bytes));
    } catch {
      throw new ModelLoadError('Not a glTF file (neither GLB nor JSON)');
    }
  }
  return buildModel(json, bin, resolve, format);
}

function decodeDataUri(uri: string): Uint8Array {
  const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(uri);
  if (!m) throw new ModelLoadError('Bad data URI');
  if (!m[1]) return new TextEncoder().encode(decodeURIComponent(m[2]));
  const s = atob(m[2]);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

function buildModel(json: Json, glbBin: Uint8Array | undefined, resolve: GltfResolver, format: string): MeshModel {
  const warnings: string[] = [];
  const asset = json.asset ?? {};
  if (asset.version && !String(asset.version).startsWith('2')) throw new ModelLoadError(`glTF ${asset.version} is not supported (2.0 only)`);
  for (const e of (json.extensionsRequired ?? []) as string[]) {
    if (COMPRESSION_EXT.has(e)) throw new ModelLoadError(`The file uses ${e} (compressed geometry), which is not supported. Re-export without compression (Blender: uncheck Draco; gltf-transform: \`gltf-transform copy in.glb out.glb\`).`);
    if (!SUPPORTED_EXT.has(e)) warnings.push(`Required extension ${e} is not supported; the model may look wrong.`);
  }
  for (const e of (json.extensionsUsed ?? []) as string[]) {
    if (COMPRESSION_EXT.has(e)) throw new ModelLoadError(`The file uses ${e} (compressed geometry), which is not supported. Re-export without compression.`);
    if (!SUPPORTED_EXT.has(e) && !(json.extensionsRequired ?? []).includes(e)) warnings.push(`Extension ${e} ignored.`);
  }

  const buffers: Uint8Array[] = ((json.buffers ?? []) as Json[]).map((b, i) => {
    if (b.uri === undefined) {
      if (!glbBin) throw new ModelLoadError(`Buffer ${i} has no data`);
      return glbBin;
    }
    if (String(b.uri).startsWith('data:')) return decodeDataUri(b.uri);
    const ext = resolve(decodeURIComponent(b.uri)) ?? resolve(b.uri);
    if (!ext) throw new ModelLoadError(`Missing external buffer "${b.uri}": drop the .bin file together with the .gltf, or use a .glb`);
    return ext;
  });
  const views: Json[] = json.bufferViews ?? [];
  const accessors: Json[] = json.accessors ?? [];

  const viewBytes = (vi: number): { bytes: Uint8Array; stride: number } => {
    const v = views[vi];
    if (!v) throw new ModelLoadError(`Missing bufferView ${vi}`);
    const buf = buffers[v.buffer];
    return { bytes: buf.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), stride: v.byteStride ?? 0 };
  };

  /** Accessor as floats (normalised integers mapped to 0..1 / -1..1 when `normalized`). */
  const readFloat = (ai: number): { data: Float32Array; width: number; count: number } => {
    const a = accessors[ai];
    if (!a) throw new ModelLoadError(`Missing accessor ${ai}`);
    const width = COMPONENTS[a.type] ?? 1;
    const count = a.count as number;
    const out = new Float32Array(count * width);
    if (a.bufferView !== undefined) {
      const { bytes, stride } = viewBytes(a.bufferView);
      const cb = BYTES[a.componentType] ?? 4;
      const step = stride || cb * width;
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const base = a.byteOffset ?? 0;
      const ct = a.componentType as number;
      const norm = a.normalized === true;
      for (let i = 0; i < count; i++) {
        const row = base + i * step;
        for (let c = 0; c < width; c++) {
          const o = row + c * cb;
          let v: number;
          switch (ct) {
            case 5126: v = dv.getFloat32(o, true); break;
            case 5120: v = dv.getInt8(o); if (norm) v = Math.max(v / 127, -1); break;
            case 5121: v = dv.getUint8(o); if (norm) v /= 255; break;
            case 5122: v = dv.getInt16(o, true); if (norm) v = Math.max(v / 32767, -1); break;
            case 5123: v = dv.getUint16(o, true); if (norm) v /= 65535; break;
            case 5125: v = dv.getUint32(o, true); break;
            default: v = 0;
          }
          out[i * width + c] = v;
        }
      }
    }
    if (a.sparse) {
      const sp = a.sparse;
      const idx = readIndicesRaw(sp.indices.bufferView, sp.indices.byteOffset ?? 0, sp.indices.componentType, sp.count);
      const vals = readFloatRaw(sp.values.bufferView, sp.values.byteOffset ?? 0, a.componentType, sp.count * width, a.normalized === true);
      for (let i = 0; i < sp.count; i++) for (let c = 0; c < width; c++) out[idx[i] * width + c] = vals[i * width + c];
    }
    return { data: out, width, count };
  };
  const readIndicesRaw = (vi: number, off: number, ct: number, count: number): Uint32Array => {
    const { bytes } = viewBytes(vi);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) out[i] = ct === 5125 ? dv.getUint32(off + i * 4, true) : ct === 5123 ? dv.getUint16(off + i * 2, true) : dv.getUint8(off + i);
    return out;
  };
  const readFloatRaw = (vi: number, off: number, ct: number, n: number, norm: boolean): Float32Array => {
    const { bytes } = viewBytes(vi);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Float32Array(n);
    const cb = BYTES[ct] ?? 4;
    for (let i = 0; i < n; i++) {
      const o = off + i * cb;
      out[i] = ct === 5126 ? dv.getFloat32(o, true) : ct === 5123 ? dv.getUint16(o, true) / (norm ? 65535 : 1) : ct === 5121 ? dv.getUint8(o) / (norm ? 255 : 1) : ct === 5122 ? dv.getInt16(o, true) / (norm ? 32767 : 1) : dv.getInt8(o) / (norm ? 127 : 1);
    }
    return out;
  };
  const readIndices = (ai: number): Uint32Array => {
    const a = accessors[ai];
    if (a.bufferView === undefined) return new Uint32Array(a.count);
    const { bytes, stride } = viewBytes(a.bufferView);
    const cb = BYTES[a.componentType] ?? 4;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Uint32Array(a.count);
    const st = stride || cb;
    const base = a.byteOffset ?? 0;
    for (let i = 0; i < a.count; i++) {
      const o = base + i * st;
      out[i] = cb === 4 ? dv.getUint32(o, true) : cb === 2 ? dv.getUint16(o, true) : dv.getUint8(o);
    }
    return out;
  };

  // ---- nodes
  const jn: Json[] = json.nodes ?? [];
  const nodes: MeshNodeDef[] = jn.map((n, i) => ({
    name: n.name ?? `node${i}`,
    parent: -1,
    t: n.translation ? [n.translation[0], n.translation[1], n.translation[2]] : [0, 0, 0],
    r: n.rotation ? [n.rotation[0], n.rotation[1], n.rotation[2], n.rotation[3]] : [0, 0, 0, 1],
    s: n.scale ? [n.scale[0], n.scale[1], n.scale[2]] : [1, 1, 1],
    matrix: n.matrix ? Float64Array.from(n.matrix) : undefined,
  }));
  jn.forEach((n, i) => {
    for (const c of (n.children ?? []) as number[]) if (nodes[c]) nodes[c].parent = i;
  });

  // nodes in the default scene (all roots when there is no scene list)
  const sceneIdx = json.scene ?? 0;
  const roots: number[] = json.scenes?.[sceneIdx]?.nodes ?? nodes.map((_, i) => i).filter((i) => nodes[i].parent < 0);
  const inScene = new Set<number>();
  const visit = (i: number) => {
    if (inScene.has(i) || !jn[i]) return;
    inScene.add(i);
    for (const c of (jn[i].children ?? []) as number[]) visit(c);
  };
  roots.forEach(visit);

  // ---- skins
  const skins: MeshSkin[] = ((json.skins ?? []) as Json[]).map((s) => {
    const joints = (s.joints ?? []) as number[];
    let inverseBind: Float32Array;
    if (s.inverseBindMatrices !== undefined) inverseBind = readFloat(s.inverseBindMatrices).data;
    else {
      inverseBind = new Float32Array(joints.length * 16);
      for (let j = 0; j < joints.length; j++) for (let k = 0; k < 4; k++) inverseBind[j * 16 + k * 5] = 1;
    }
    return { joints, inverseBind };
  });

  // ---- materials: first base colour texture wins for the whole model (v1)
  const materials: Json[] = json.materials ?? [];
  let baseColor: [number, number, number, number] = [0.8, 0.8, 0.8, 1];
  let texture: MeshTexture | null = null;
  let texSet = false;
  const readImage = (ii: number): MeshTexture | null => {
    const im = json.images?.[ii];
    if (!im) return null;
    if (im.bufferView !== undefined) return { bytes: viewBytes(im.bufferView).bytes.slice(), mime: im.mimeType ?? 'image/png' };
    if (typeof im.uri === 'string') {
      if (im.uri.startsWith('data:')) return { bytes: decodeDataUri(im.uri), mime: /^data:([^;,]*)/.exec(im.uri)?.[1] || 'image/png' };
      const b = resolve(decodeURIComponent(im.uri)) ?? resolve(im.uri);
      if (b) return { bytes: b, mime: /\.jpe?g$/i.test(im.uri) ? 'image/jpeg' : 'image/png' };
      warnings.push(`Texture image "${im.uri}" not found (drop it together with the .gltf).`);
    }
    return null;
  };

  // ---- meshes, flattened per node instance
  const parts: MeshPart[] = [];
  const idxAll: number[] = [];
  const uvParts: (Float32Array | null)[] = [];
  let vtx = 0;
  let anyUv = false;
  const jmeshes: Json[] = json.meshes ?? [];
  for (const ni of [...inScene].sort((a, b) => a - b)) {
    const n = jn[ni];
    if (n.mesh === undefined) continue;
    const m = jmeshes[n.mesh];
    if (!m) continue;
    const weights: number[] | undefined = n.weights ?? m.weights;
    if (weights) nodes[ni].weights = weights.slice();
    for (const p of (m.primitives ?? []) as Json[]) {
      if (p.extensions && Object.keys(p.extensions).some((e) => COMPRESSION_EXT.has(e))) throw new ModelLoadError('Compressed primitives (Draco / meshopt) are not supported. Re-export without compression.');
      const mode = p.mode ?? 4;
      if (mode !== 4 && mode !== 5 && mode !== 6) {
        warnings.push(`Primitive with mode ${mode} (points / lines) skipped.`);
        continue;
      }
      const at = p.attributes ?? {};
      if (at.POSITION === undefined) continue;
      const pos = readFloat(at.POSITION);
      const count = pos.count;
      let raw: Uint32Array = p.indices !== undefined ? readIndices(p.indices) : Uint32Array.from({ length: count }, (_, i) => i);
      if (mode === 5) raw = stripToList(raw);
      else if (mode === 6) raw = fanToList(raw);
      const nrm = at.NORMAL !== undefined ? readFloat(at.NORMAL).data : computeNormals(pos.data, raw);
      const uv = at.TEXCOORD_0 !== undefined ? readFloat(at.TEXCOORD_0).data : null;
      if (uv) anyUv = true;
      uvParts.push(uv && uv.length === count * 2 ? uv : null);
      const morphPos: Float32Array[] = [];
      const morphNrm: (Float32Array | null)[] = [];
      for (const t of (p.targets ?? []) as Json[]) {
        morphPos.push(t.POSITION !== undefined ? readFloat(t.POSITION).data : new Float32Array(count * 3));
        morphNrm.push(t.NORMAL !== undefined ? readFloat(t.NORMAL).data : null);
      }
      let skin = -1, joints: Uint16Array | null = null, wts: Float32Array | null = null;
      if (n.skin !== undefined && at.JOINTS_0 !== undefined && at.WEIGHTS_0 !== undefined) {
        skin = n.skin;
        joints = Uint16Array.from(readFloat(at.JOINTS_0).data);
        wts = readFloat(at.WEIGHTS_0).data;
        if (at.JOINTS_1 !== undefined) warnings.push('More than 4 joint influences per vertex: only the first 4 are used.');
      }
      parts.push({ node: ni, vertexStart: vtx, vertexCount: count, basePos: pos.data, baseNrm: nrm, morphPos, morphNrm, skin, joints, weights: wts });
      for (let i = 0; i < raw.length; i++) idxAll.push(raw[i] + vtx);
      vtx += count;
      // material
      const mat = p.material !== undefined ? materials[p.material] : undefined;
      const pbr = mat?.pbrMetallicRoughness;
      if (pbr && !texSet) {
        if (Array.isArray(pbr.baseColorFactor)) baseColor = [pbr.baseColorFactor[0], pbr.baseColorFactor[1], pbr.baseColorFactor[2], pbr.baseColorFactor[3] ?? 1];
        const ti = pbr.baseColorTexture?.index;
        if (ti !== undefined && json.textures?.[ti]?.source !== undefined) {
          texture = readImage(json.textures[ti].source);
          texSet = !!texture;
        }
      }
    }
  }
  if (!parts.length) throw new ModelLoadError('The file has no triangle meshes in its scene');
  let uvs: Float32Array | null = null;
  if (anyUv) {
    uvs = new Float32Array(vtx * 2);
    parts.forEach((p, k) => {
      const u = uvParts[k];
      if (u) uvs!.set(u, p.vertexStart * 2);
    });
  }

  // ---- animations
  const clips: AnimClip[] = ((json.animations ?? []) as Json[]).map((a, ai) => {
    const channels: AnimChannel[] = [];
    let duration = 0;
    for (const c of (a.channels ?? []) as Json[]) {
      const s = a.samplers?.[c.sampler];
      const path = c.target?.path as AnimPath;
      if (!s || c.target?.node === undefined || !['translation', 'rotation', 'scale', 'weights'].includes(path)) continue;
      const times = readFloat(s.input).data;
      const out = readFloat(s.output);
      const interp = (s.interpolation ?? 'LINEAR') as AnimChannel['interp'];
      const keys = times.length;
      const perKey = out.data.length / Math.max(1, keys);
      const width = interp === 'CUBICSPLINE' ? perKey / 3 : perKey;
      channels.push({ node: c.target.node, path, interp, times, values: out.data, width: Math.round(width) });
      if (keys) duration = Math.max(duration, times[keys - 1]);
    }
    return { name: a.name ?? `Animation ${ai + 1}`, duration, channels };
  });

  const indices = Uint32Array.from(idxAll);
  const animated = clips.some((c) => c.channels.length > 0);
  return {
    format, nodes, parts, skins, clips, indices, uvs, vertexCount: vtx, triangleCount: indices.length / 3,
    baseColor, texture, warnings, animated,
  };
}

function stripToList(s: Uint32Array): Uint32Array {
  const out: number[] = [];
  for (let i = 0; i + 2 < s.length; i++) {
    if (i % 2 === 0) out.push(s[i], s[i + 1], s[i + 2]);
    else out.push(s[i + 1], s[i], s[i + 2]);
  }
  return Uint32Array.from(out);
}

function fanToList(s: Uint32Array): Uint32Array {
  const out: number[] = [];
  for (let i = 1; i + 1 < s.length; i++) out.push(s[0], s[i], s[i + 1]);
  return Uint32Array.from(out);
}

/** Area-weighted smooth vertex normals. */
export function computeNormals(pos: ArrayLike<number>, idx: ArrayLike<number>): Float32Array {
  const n = new Float32Array(pos.length);
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) {
      n[o] += nx;
      n[o + 1] += ny;
      n[o + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}
