/**
 * PNG encoder for 8- and 16-bit RGBA (exact values, no canvas premultiply round trip).
 * Rows use the Sub filter, compressed with fflate. Runs in a worker for final renders (pngWorker.ts),
 * and directly in tests.
 */
import { zlibSync } from 'fflate';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array, crc = 0xffffffff): number {
  let c = crc;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return c;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, (crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}

export interface PngOptions {
  /** zlib level 0..9 (default 6). */
  level?: number;
  /** Add an sRGB chunk (default true). */
  srgb?: boolean;
}

/** RGBA pixels (Uint8Array for 8-bit, Uint16Array for 16-bit) -> PNG bytes. */
export function encodePng(width: number, height: number, pixels: Uint8Array | Uint16Array, opts: PngOptions = {}): Uint8Array {
  const bits = pixels instanceof Uint16Array ? 16 : 8;
  const bpp = bits === 16 ? 8 : 4;
  const rowLen = width * bpp;
  const raw = new Uint8Array((rowLen + 1) * height);
  // big-endian bytes of the row
  const row = new Uint8Array(rowLen);
  for (let y = 0; y < height; y++) {
    if (bits === 16) {
      const p = pixels as Uint16Array;
      for (let i = 0, o = y * width * 4; i < width * 4; i++, o++) {
        row[i * 2] = p[o] >> 8;
        row[i * 2 + 1] = p[o] & 0xff;
      }
    } else row.set((pixels as Uint8Array).subarray(y * rowLen, y * rowLen + rowLen));
    const base = y * (rowLen + 1);
    raw[base] = 1; // Sub filter
    for (let i = 0; i < rowLen; i++) raw[base + 1 + i] = (row[i] - (i >= bpp ? row[i - bpp] : 0)) & 0xff;
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = bits;
  ihdr[9] = 6; // RGBA
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...(opts.srgb === false ? [] : [chunk('sRGB', new Uint8Array([0]))]),
    chunk('IDAT', zlibSync(raw, { level: (opts.level ?? 6) as 6 })),
    chunk('IEND', new Uint8Array(0)),
  ];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Minimal PNG reader for tests and checks: size, bit depth, colour type. */
export function pngInfo(bytes: Uint8Array): { width: number; height: number; bitDepth: number; colorType: number } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG');
  return { width: dv.getUint32(16), height: dv.getUint32(20), bitDepth: bytes[24], colorType: bytes[25] };
}
