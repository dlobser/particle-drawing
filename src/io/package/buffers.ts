/**
 * Moves bulk numeric arrays out of the document into little-endian binary buffers and back
 * (spec "format": JSON for structure, buffers referenced by buffer/offset/stride, like glTF).
 *
 * Packed (in project.json):
 *   stroke.curve.points -> { buffer, offset, stride: 36, length, componentType: 'f32' }
 *   stroke.raw          -> { buffer, offset, count, layout, length, componentType }   (data removed)
 *   stroke.normals      -> { buffer, offset, stride: 12, length, componentType }
 *   any numeric array of >= FIELD_MIN_LENGTH inside doc.fields -> same reference shape (fields buffer)
 * doc.buffers -> [{ file: 'buffers/strokes-0001.bin', byteLength }, { file: 'buffers/fields-0001.bin', ... }]
 *
 * Values are stored as float32 (compact; a second save is bit-stable). A reference whose
 * componentType is 'f64' is read as float64 (reserved for lossless writers).
 */
import type { PDDocument } from '../../core/types';

export interface BufferRef {
  buffer: number;
  offset: number;
  length: number;
  componentType: 'f32' | 'f64';
  stride?: number;
}

export interface PackedBuffers {
  /** JSON-ready document copy with arrays replaced by references. */
  json: Record<string, unknown>;
  /** file path inside the package -> bytes */
  files: Map<string, Uint8Array>;
}

const FIELD_MIN_LENGTH = 64;
const STROKE_FILE = 'buffers/strokes-0001.bin';
const FIELD_FILE = 'buffers/fields-0001.bin';

class BufferBuilder {
  private chunks: Float32Array[] = [];
  private bytes = 0;
  constructor(readonly index: number) {}
  add(values: ArrayLike<number>, stride?: number): BufferRef {
    const arr = Float32Array.from(values as ArrayLike<number>);
    const ref: BufferRef = { buffer: this.index, offset: this.bytes, length: arr.length, componentType: 'f32' };
    if (stride) ref.stride = stride;
    this.chunks.push(arr);
    this.bytes += arr.byteLength; // float32: always 4-byte aligned
    return ref;
  }
  get byteLength() {
    return this.bytes;
  }
  bytesOut(): Uint8Array {
    const out = new Uint8Array(this.bytes);
    const dv = new DataView(out.buffer);
    let o = 0;
    for (const c of this.chunks) {
      for (let i = 0; i < c.length; i++, o += 4) dv.setFloat32(o, c[i], true);
    }
    return out;
  }
}

const isNumArray = (v: unknown): v is number[] => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number');

export function isBufferRef(v: unknown): v is BufferRef {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return typeof r.buffer === 'number' && typeof r.offset === 'number' && typeof r.length === 'number';
}

/** Deep copy of plain JSON data. */
const cloneJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function packBuffers(doc: PDDocument): PackedBuffers {
  const json = cloneJson(doc) as unknown as Record<string, unknown>;
  const strokesBuf = new BufferBuilder(0);
  const fieldsBuf = new BufferBuilder(1);
  const strokes = (json.strokes as Record<string, unknown>[]) ?? [];
  for (const s of strokes) {
    const curve = s.curve as Record<string, unknown> | undefined;
    if (curve && isNumArray(curve.points)) curve.points = strokesBuf.add(curve.points, 36);
    const raw = s.raw as Record<string, unknown> | undefined;
    if (raw && isNumArray(raw.data)) {
      const ref = strokesBuf.add(raw.data);
      delete raw.data;
      Object.assign(raw, { buffer: ref.buffer, offset: ref.offset, length: ref.length, componentType: ref.componentType });
    }
    if (isNumArray(s.normals)) s.normals = strokesBuf.add(s.normals, 12);
  }
  const visit = (o: unknown): unknown => {
    if (isNumArray(o) && o.length >= FIELD_MIN_LENGTH) return fieldsBuf.add(o);
    if (Array.isArray(o)) return o.map(visit);
    if (o && typeof o === 'object') {
      const r = o as Record<string, unknown>;
      for (const k of Object.keys(r)) r[k] = visit(r[k]);
    }
    return o;
  };
  json.fields = visit(json.fields ?? []);

  const files = new Map<string, Uint8Array>();
  const buffers: { file: string; byteLength: number }[] = [];
  buffers.push({ file: STROKE_FILE, byteLength: strokesBuf.byteLength });
  files.set(STROKE_FILE, strokesBuf.bytesOut());
  buffers.push({ file: FIELD_FILE, byteLength: fieldsBuf.byteLength });
  files.set(FIELD_FILE, fieldsBuf.bytesOut());
  // whatever the in-memory doc held in `buffers` (normally nothing) is kept aside, not lost
  if (Array.isArray(doc.buffers) && doc.buffers.length) json.inlineBuffers = cloneJson(doc.buffers);
  json.buffers = buffers;
  return { json, files };
}

function readRef(ref: BufferRef, bufs: Uint8Array[]): number[] {
  const b = bufs[ref.buffer];
  if (!b) throw new Error(`Missing buffer ${ref.buffer}`);
  const size = ref.componentType === 'f64' ? 8 : 4;
  if (ref.offset < 0 || ref.offset + ref.length * size > b.byteLength) throw new Error(`Buffer reference out of range (buffer ${ref.buffer}, offset ${ref.offset})`);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = new Array<number>(ref.length);
  for (let i = 0; i < ref.length; i++) out[i] = size === 8 ? dv.getFloat64(ref.offset + i * 8, true) : dv.getFloat32(ref.offset + i * 4, true);
  return out;
}

/** Inverse of packBuffers: resolves references in place on a parsed project.json. */
export function unpackBuffers(json: Record<string, unknown>, readFile: (path: string) => Uint8Array | undefined): Record<string, unknown> {
  const list = Array.isArray(json.buffers) ? (json.buffers as { file?: string }[]) : [];
  const bufs = list.map((b) => {
    const f = b.file ? readFile(b.file) : undefined;
    if (!f) throw new Error(`Package is missing ${b.file ?? 'a buffer file'}`);
    return f;
  });
  for (const s of (json.strokes as Record<string, unknown>[]) ?? []) {
    const curve = s.curve as Record<string, unknown> | undefined;
    if (curve && isBufferRef(curve.points)) curve.points = readRef(curve.points, bufs);
    const raw = s.raw as Record<string, unknown> | undefined;
    if (raw && isBufferRef(raw)) {
      const r = raw as Record<string, unknown>;
      r.data = readRef(raw, bufs);
      for (const k of ['buffer', 'offset', 'length', 'componentType']) delete r[k];
    }
    if (isBufferRef(s.normals)) s.normals = readRef(s.normals, bufs);
  }
  const visit = (o: unknown): unknown => {
    if (isBufferRef(o)) return readRef(o, bufs);
    if (Array.isArray(o)) return o.map(visit);
    if (o && typeof o === 'object') {
      const r = o as Record<string, unknown>;
      for (const k of Object.keys(r)) r[k] = visit(r[k]);
    }
    return o;
  };
  json.fields = visit(json.fields ?? []);
  json.buffers = Array.isArray(json.inlineBuffers) ? json.inlineBuffers : [];
  delete json.inlineBuffers;
  return json;
}
