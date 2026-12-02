/**
 * Wavefront OBJ: v / vt / vn / f (any polygon, fan-triangulated; negative indices). Materials (.mtl)
 * are not read (flat base colour). FBX is not parsed: see fbxNotice.
 */
import { computeNormals, ModelLoadError } from './gltf';
import type { MeshModel } from './types';

export function parseObj(text: string): MeshModel {
  const v: number[] = [], vt: number[] = [], vn: number[] = [];
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
  const keyToVertex = new Map<string, number>();
  const warnings: string[] = [];
  let hasNormals = true, hasUv = false, faces = 0;
  const lines = text.split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    let line = lines[li];
    while (line.endsWith('\\') && li + 1 < lines.length) line = line.slice(0, -1) + ' ' + lines[++li];
    const t = line.trim();
    if (!t || t[0] === '#') continue;
    const parts = t.split(/\s+/);
    switch (parts[0]) {
      case 'v':
        v.push(+parts[1] || 0, +parts[2] || 0, +parts[3] || 0);
        break;
      case 'vt':
        vt.push(+parts[1] || 0, +parts[2] || 0);
        break;
      case 'vn':
        vn.push(+parts[1] || 0, +parts[2] || 0, +parts[3] || 0);
        break;
      case 'f': {
        const corners: number[] = [];
        for (let k = 1; k < parts.length; k++) {
          const [a, b, c] = parts[k].split('/');
          const ai = resolveIndex(a, v.length / 3), bi = b ? resolveIndex(b, vt.length / 2) : -1, ci = c ? resolveIndex(c, vn.length / 3) : -1;
          if (ai < 0) continue;
          const key = `${ai}/${bi}/${ci}`;
          let vi = keyToVertex.get(key);
          if (vi === undefined) {
            vi = pos.length / 3;
            keyToVertex.set(key, vi);
            pos.push(v[ai * 3], v[ai * 3 + 1], v[ai * 3 + 2]);
            if (ci >= 0) nrm.push(vn[ci * 3], vn[ci * 3 + 1], vn[ci * 3 + 2]);
            else {
              hasNormals = false;
              nrm.push(0, 0, 0);
            }
            if (bi >= 0) {
              hasUv = true;
              uv.push(vt[bi * 2], vt[bi * 2 + 1]);
            } else uv.push(0, 0);
          }
          corners.push(vi);
        }
        for (let k = 1; k + 1 < corners.length; k++) idx.push(corners[0], corners[k], corners[k + 1]);
        faces++;
        break;
      }
      case 'mtllib':
        warnings.push('OBJ materials (.mtl) are not read; the model uses a flat colour.');
        break;
      default:
        break;
    }
  }
  if (!faces || !idx.length) throw new ModelLoadError('The OBJ file has no faces');
  const positions = Float32Array.from(pos);
  const indices = Uint32Array.from(idx);
  const normals = hasNormals ? Float32Array.from(nrm) : computeNormals(positions, indices);
  const count = positions.length / 3;
  return {
    format: 'obj',
    nodes: [{ name: 'root', parent: -1, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }],
    parts: [{ node: 0, vertexStart: 0, vertexCount: count, basePos: positions, baseNrm: normals, morphPos: [], morphNrm: [], skin: -1, joints: null, weights: null }],
    skins: [],
    clips: [],
    indices,
    uvs: hasUv ? Float32Array.from(uv) : null,
    vertexCount: count,
    triangleCount: indices.length / 3,
    baseColor: [0.8, 0.8, 0.8, 1],
    texture: null,
    warnings: [...new Set(warnings)],
    animated: false,
  };
}

function resolveIndex(s: string, n: number): number {
  const i = parseInt(s, 10);
  if (!Number.isFinite(i) || i === 0) return -1;
  const r = i < 0 ? n + i : i - 1;
  return r >= 0 && r < n ? r : -1;
}

export const FBX_NOTICE =
  'FBX is not supported directly. Convert it to glTF (.glb) first: Blender (File > Import > FBX, then File > Export > glTF 2.0), or the FBX2glTF command-line tool.';
