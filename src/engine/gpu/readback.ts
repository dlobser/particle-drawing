/**
 * Texture readback with the row padding WebGPU requires (copyTextureToBuffer: bytesPerRow must be a
 * multiple of 256). Use this for every readback (tests, exports, pixel hashes) instead of copying
 * with bytesPerRow = width x 4, which fails for most widths.
 */
export const COPY_ROW_ALIGN = 256;

export function paddedBytesPerRow(width: number, bytesPerPixel: number): number {
  return Math.ceil((width * bytesPerPixel) / COPY_ROW_ALIGN) * COPY_ROW_ALIGN;
}

/** Remove row padding: `padded` rows of `stride` bytes -> tight rows of width x bpp bytes. */
export function unpadRows(padded: Uint8Array, width: number, height: number, bytesPerPixel: number, stride: number): Uint8Array {
  const row = width * bytesPerPixel;
  if (row === stride) return padded.slice(0, row * height);
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) out.set(padded.subarray(y * stride, y * stride + row), y * row);
  return out;
}

/**
 * Read an 8-bit RGBA or BGRA texture (needs COPY_SRC usage) as tight RGBA bytes (BGRA is swizzled).
 */
export async function readTextureRGBA8(device: GPUDevice, texture: GPUTexture, width: number, height: number): Promise<Uint8Array> {
  const stride = paddedBytesPerRow(width, 4);
  const buffer = device.createBuffer({ label: 'readback', size: stride * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder({ label: 'readback' });
  enc.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: stride, rowsPerImage: height }, { width, height });
  device.queue.submit([enc.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  const px = unpadRows(new Uint8Array(buffer.getMappedRange()), width, height, 4, stride);
  buffer.unmap();
  buffer.destroy();
  if (texture.format.startsWith('bgra')) {
    for (let i = 0; i < px.length; i += 4) {
      const b = px[i];
      px[i] = px[i + 2];
      px[i + 2] = b;
    }
  }
  return px;
}

/** FNV-1a hash of bytes (pixel hashes for determinism checks). */
export function hashBytes(b: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) {
    h ^= b[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
