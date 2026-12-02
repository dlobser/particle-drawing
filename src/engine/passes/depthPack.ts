/**
 * Byte encodings of the auxiliary passes (depth, stroke id) shared by the GPU pass (auxPasses.ts),
 * the Forge node, exports and tests. Everything here is plain maths: the WGSL in auxPasses.ts mirrors
 * packDepth / idCode exactly.
 *
 * Depth (8-bit RGBA, linear view depth z = distance along the camera axis, in units):
 *   v = 1 - clamp((z - near) / (far - near), 0, 1)        white = near, black = far (Forge's convention)
 *   q = round(v * 65535)
 *   R = q >> 8 (coarse, usable alone as an 8-bit depth), G = q & 255 (fine), B = 255 covered / 0 empty, A = 255
 * Decode: q = R * 256 + G (bytes) or, from 0..1 texture values, q = round(r * 255) * 256 + round(g * 255);
 *   z = far - (q / 65535) * (far - near); B < 128 means no stroke there (z = Infinity).
 *
 * Stroke id (8-bit RGBA): code = 24-bit FNV-1a hash of the stroke id (0 reserved for empty, so a hash
 *   of 0 becomes 1); R = code >> 16, G = (code >> 8) & 255, B = code & 255, A = 255 covered, 0 empty
 *   (RGBA = 0 on empty pixels). Collisions are possible (1 in 16.7M per pair); resolve a code with
 *   `strokeIdForCode`.
 */

export const DEPTH_EMPTY: readonly [number, number, number, number] = [0, 0, 0, 255];

/** Pack a linear view depth into RGBA bytes (see the file comment). Infinity / NaN = empty. */
export function packDepth(z: number, near: number, far: number): [number, number, number, number] {
  if (!Number.isFinite(z)) return [0, 0, 0, 255];
  const span = far - near;
  const n = span > 0 ? (z - near) / span : 0;
  const v = 1 - Math.min(1, Math.max(0, n));
  const q = Math.round(v * 65535);
  return [q >> 8, q & 255, 255, 255];
}

/** Decode RGBA bytes back to a linear view depth (Infinity when the pixel is empty). */
export function unpackDepth(r: number, g: number, b: number, near: number, far: number): number {
  if (b < 128) return Infinity;
  const q = r * 256 + g;
  return far - (q / 65535) * (far - near);
}

/** Depth resolution of the 16-bit packing over a range, in units per step. */
export const depthStep = (near: number, far: number) => (far - near) / 65535;

/** 24-bit FNV-1a hash of a stroke id; never 0 (0 = empty). */
export function idCode(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const c = (h ^ (h >>> 24)) & 0xffffff;
  return c === 0 ? 1 : c;
}

export function packId(code: number): [number, number, number, number] {
  if (!code) return [0, 0, 0, 0];
  return [(code >> 16) & 255, (code >> 8) & 255, code & 255, 255];
}

/** Code of an id pixel (0 = empty). */
export function unpackId(r: number, g: number, b: number, a: number): number {
  return a < 128 ? 0 : (r << 16) | (g << 8) | b;
}

/** Find the stroke whose code matches (first in the list). */
export function strokeIdForCode(code: number, ids: Iterable<string>): string | null {
  if (!code) return null;
  for (const id of ids) if (idCode(id) === code) return id;
  return null;
}
