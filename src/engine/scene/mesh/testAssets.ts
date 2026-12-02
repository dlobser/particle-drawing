/**
 * Small generated glTF assets for tests and in-app checks: a cube, a UV sphere, and a two-bone
 * skinned strip with a bend animation. `writeGlb(json, bin)` packs a GLB.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export function writeGlb(json: Json, bin: Uint8Array): Uint8Array {
  const enc = new TextEncoder();
  let js = enc.encode(JSON.stringify(json));
  const jpad = (4 - (js.length % 4)) % 4;
  if (jpad) {
    const p = new Uint8Array(js.length + jpad);
    p.set(js);
    p.fill(0x20, js.length);
    js = p;
  }
  const bpad = (4 - (bin.length % 4)) % 4;
  const binLen = bin.length + bpad;
  const total = 12 + 8 + js.length + (bin.length ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(js, 20);
  if (bin.length) {
    const o = 20 + js.length;
    dv.setUint32(o, binLen, true);
    dv.setUint32(o + 4, 0x004e4942, true);
    out.set(bin, o + 8);
  }
  return out;
}

/** Builder for buffer views / accessors in one binary buffer. */
class BinBuilder {
  chunks: Uint8Array[] = [];
  length = 0;
  views: Json[] = [];
  accessors: Json[] = [];
  add(data: Float32Array | Uint32Array | Uint16Array, type: string, componentType: number, extra: Json = {}): number {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) {
      this.chunks.push(new Uint8Array(pad));
      this.length += pad;
    }
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.length });
    this.chunks.push(bytes.slice());
    this.length += bytes.length;
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type] ?? 1;
    this.accessors.push({ bufferView: this.views.length - 1, componentType, count: data.length / width, type, ...extra });
    return this.accessors.length - 1;
  }
  bin(): Uint8Array {
    const out = new Uint8Array(this.length);
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}

function minMax(p: Float32Array): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let c = 0; c < 3; c++) {
    min[c] = Math.min(min[c], p[i + c]);
    max[c] = Math.max(max[c], p[i + c]);
  }
  return { min, max };
}

/** Unit cube (-0.5..0.5), 24 vertices with face normals, 12 triangles; optional Y rotation animation. */
export function cubeGlb(opts: { animate?: boolean } = {}): Uint8Array {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  for (const [n, u, v] of faces) {
    const b = pos.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let c = 0; c < 3; c++) pos.push(0.5 * n[c] + 0.5 * su * u[c] + 0.5 * sv * v[c]);
      nrm.push(...n);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const B = new BinBuilder();
  const P = Float32Array.from(pos);
  const pa = B.add(P, 'VEC3', 5126, minMax(P));
  const na = B.add(Float32Array.from(nrm), 'VEC3', 5126);
  const ia = B.add(Uint32Array.from(idx), 'SCALAR', 5125);
  const json: Json = {
    asset: { version: '2.0', generator: 'particle-drawing test' },
    scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Cube', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: pa, NORMAL: na }, indices: ia, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.8, 0.3, 0.2, 1] } }],
  };
  if (opts.animate) {
    const ti = B.add(Float32Array.from([0, 1]), 'SCALAR', 5126, { min: [0], max: [1] });
    const s = Math.SQRT1_2;
    const ro = B.add(Float32Array.from([0, 0, 0, 1, 0, s, 0, s]), 'VEC4', 5126);
    json.animations = [{ name: 'Turn', samplers: [{ input: ti, output: ro, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }] }];
  }
  json.buffers = [{ byteLength: B.length }];
  json.bufferViews = B.views;
  json.accessors = B.accessors;
  return writeGlb(json, B.bin());
}

/** UV sphere of radius 1 with smooth normals (rings x segments quads). */
export function sphereGlb(rings = 32, segments = 48): Uint8Array {
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const th = (r / rings) * Math.PI;
    for (let s = 0; s <= segments; s++) {
      const ph = (s / segments) * Math.PI * 2;
      const x = Math.sin(th) * Math.sin(ph), y = Math.cos(th), z = Math.sin(th) * Math.cos(ph);
      pos.push(x, y, z);
      nrm.push(x, y, z);
      uv.push(s / segments, r / rings);
    }
  }
  const W = segments + 1;
  for (let r = 0; r < rings; r++) for (let s = 0; s < segments; s++) {
    const a = r * W + s, b = a + W;
    if (r > 0) idx.push(a, b, a + 1);
    if (r < rings - 1) idx.push(a + 1, b, b + 1);
  }
  const B = new BinBuilder();
  const P = Float32Array.from(pos);
  const pa = B.add(P, 'VEC3', 5126, minMax(P));
  const na = B.add(Float32Array.from(nrm), 'VEC3', 5126);
  const ta = B.add(Float32Array.from(uv), 'VEC2', 5126);
  const ia = B.add(Uint32Array.from(idx), 'SCALAR', 5125);
  const json: Json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Sphere', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: pa, NORMAL: na, TEXCOORD_0: ta }, indices: ia }] }],
    buffers: [{ byteLength: B.length }], bufferViews: B.views, accessors: B.accessors,
  };
  return writeGlb(json, B.bin());
}

/**
 * A strip along +X from 0 to 2 (width 0.4 in Y, facing +Z), 2 bones: root at x = 0, tip bone at x = 1.
 * Vertices with x < 1 follow the root, x > 1 the tip, x = 1 half / half. Animation "Bend": the tip bone
 * rotates about +Z from 0 to 90 degrees over 1 s.
 */
export function skinnedStripGlb(segments = 8): Uint8Array {
  const pos: number[] = [], nrm: number[] = [], joints: number[] = [], weights: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const x = (2 * i) / segments;
    for (const y of [-0.2, 0.2]) {
      pos.push(x, y, 0);
      nrm.push(0, 0, 1);
      const w1 = x < 1 - 1e-6 ? 0 : x > 1 + 1e-6 ? 1 : 0.5;
      joints.push(0, 1, 0, 0);
      weights.push(1 - w1, w1, 0, 0);
    }
    if (i < segments) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const B = new BinBuilder();
  const P = Float32Array.from(pos);
  const pa = B.add(P, 'VEC3', 5126, minMax(P));
  const na = B.add(Float32Array.from(nrm), 'VEC3', 5126);
  const ja = B.add(Uint16Array.from(joints), 'VEC4', 5123);
  const wa = B.add(Float32Array.from(weights), 'VEC4', 5126);
  const ia = B.add(Uint32Array.from(idx), 'SCALAR', 5125);
  // inverse bind matrices: bone 0 at origin (identity), bone 1 at x = 1 (translate -1)
  const ibm = new Float32Array(32);
  for (const k of [0, 5, 10, 15]) {
    ibm[k] = 1;
    ibm[16 + k] = 1;
  }
  ibm[16 + 12] = -1;
  const ba = B.add(ibm, 'MAT4', 5126);
  const ti = B.add(Float32Array.from([0, 1]), 'SCALAR', 5126, { min: [0], max: [1] });
  const s = Math.SQRT1_2;
  const ro = B.add(Float32Array.from([0, 0, 0, 1, 0, 0, s, s]), 'VEC4', 5126);
  const json: Json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: 'Strip', mesh: 0, skin: 0 },
      { name: 'Root', children: [2] },
      { name: 'Tip', translation: [1, 0, 0] },
    ],
    skins: [{ joints: [1, 2], inverseBindMatrices: ba }],
    meshes: [{ primitives: [{ attributes: { POSITION: pa, NORMAL: na, JOINTS_0: ja, WEIGHTS_0: wa }, indices: ia }] }],
    animations: [{ name: 'Bend', samplers: [{ input: ti, output: ro }], channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }] }],
    buffers: [{ byteLength: B.length }], bufferViews: B.views, accessors: B.accessors,
  };
  return writeGlb(json, B.bin());
}
