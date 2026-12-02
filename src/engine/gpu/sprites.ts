/**
 * Image texture arrays with mipmaps, loaded from image assets (inline data URLs).
 *  - SpriteAtlas: dot sprites. Layers 0-2 are built in (soft disc, hard disc, square). A PNG may be a
 *    grid atlas (cols x rows cells chosen per dot); the whole image is fitted into one layer.
 *  - RibbonTextures: ribbon textures (1024 x 256 per layer, aspect kept separately). Layer 0 is white.
 * Images are white-or-coloured RGB with straight alpha; shaders multiply by the stroke colour.
 * Mip levels are made by resizing the image per level (createImageBitmap), so no GPU mip pass.
 */
import type { Asset } from '../../core/types';

export const SPRITE_SIZE = 256;
export const MAX_SPRITES = 16;
const BUILT_IN: Record<string, number> = { soft: 0, hard: 1, square: 2 };

export function makeBuiltInSprite(kind: 'soft' | 'hard' | 'square', size = SPRITE_SIZE): Uint8Array<ArrayBuffer> {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1, v = ((y + 0.5) / size) * 2 - 1;
      const r = Math.hypot(u, v);
      const aa = Math.max(2 / size, 0.02);
      let a: number;
      if (kind === 'soft') a = Math.pow(Math.max(0, 1 - r * r), 2);
      else if (kind === 'hard') a = Math.min(1, Math.max(0, (0.96 - r) / aa));
      else a = Math.min(1, Math.max(0, (0.96 - Math.max(Math.abs(u), Math.abs(v))) / aa));
      const o = (y * size + x) * 4;
      px[o] = px[o + 1] = px[o + 2] = 255;
      px[o + 3] = Math.round(a * 255);
    }
  }
  return px;
}

/**
 * Next mip level of a straight-alpha RGBA8 image: 2 x 2 box filter (colour weighted by alpha). Mips must
 * be averages so a dot drawn a few pixels wide carries the same ink as a large one: re-drawing the
 * sprite function at each size (point samples) made the 1 x 1 level of the soft disc 1.0 instead of its
 * mean ~0.26, so small dots (low resolution, far away) came out several times too bright.
 */
export function downsampleRGBA(src: Uint8Array, w: number, h: number): { px: Uint8Array<ArrayBuffer>; w: number; h: number } {
  const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      let a = 0, r = 0, g = 0, b = 0, n = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(w - 1, x * 2 + dx), sy = Math.min(h - 1, y * 2 + dy);
          const o = (sy * w + sx) * 4, sa = src[o + 3];
          r += src[o] * sa; g += src[o + 1] * sa; b += src[o + 2] * sa; a += sa; n++;
        }
      }
      const o = (y * nw + x) * 4;
      out[o] = a ? Math.round(r / a) : 0;
      out[o + 1] = a ? Math.round(g / a) : 0;
      out[o + 2] = a ? Math.round(b / a) : 0;
      out[o + 3] = Math.round(a / n);
    }
  }
  return { px: out, w: nw, h: nh };
}

export const mipCount = (w: number, h: number) => Math.floor(Math.log2(Math.max(w, h))) + 1;

/** True for assets that hold an image (not audio, fonts...). */
export function isImageAsset(a: Asset): boolean {
  if (!a.dataUrl) return false;
  if (a.mime) return a.mime.startsWith('image/');
  return a.dataUrl.startsWith('data:image/');
}

class ImageArray {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  protected layers = new Map<string, number>();
  protected aspects = new Map<string, number>();
  private loading = new Set<string>();
  protected next: number;
  onLoaded?: () => void;

  constructor(protected device: GPUDevice, label: string, readonly width: number, readonly height: number, readonly maxLayers: number, firstFree: number) {
    this.texture = device.createTexture({
      label,
      size: [width, height, maxLayers],
      mipLevelCount: mipCount(width, height),
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.view = this.texture.createView({ dimension: '2d-array' });
    this.next = firstFree;
  }

  protected writeLevels(layer: number, make: (w: number, h: number) => Uint8Array<ArrayBuffer>) {
    const levels = mipCount(this.width, this.height);
    for (let l = 0; l < levels; l++) {
      const w = Math.max(1, this.width >> l), h = Math.max(1, this.height >> l);
      this.device.queue.writeTexture({ texture: this.texture, origin: [0, 0, layer], mipLevel: l }, make(w, h), { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, 1]);
    }
  }

  /** Start loading any image assets not loaded yet. */
  sync(assets: Asset[]) {
    for (const a of assets) {
      if (!isImageAsset(a) || this.layers.has(a.id) || this.loading.has(a.id)) continue;
      if (this.next >= this.maxLayers) return;
      this.loading.add(a.id);
      void this.load(a);
    }
  }

  private async load(a: Asset) {
    try {
      const blob = await (await fetch(a.dataUrl!)).blob();
      const full = await createImageBitmap(blob);
      const aspect = full.width / Math.max(1, full.height);
      full.close();
      const layer = this.next++;
      const levels = mipCount(this.width, this.height);
      for (let l = 0; l < levels; l++) {
        const w = Math.max(1, this.width >> l), h = Math.max(1, this.height >> l);
        const bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'none' });
        this.device.queue.copyExternalImageToTexture({ source: bmp }, { texture: this.texture, origin: [0, 0, layer], mipLevel: l }, [w, h, 1]);
        bmp.close();
      }
      this.layers.set(a.id, layer);
      this.aspects.set(a.id, aspect);
      this.onLoaded?.();
    } catch (e) {
      console.warn(`Image ${a.id} failed to load`, e);
    } finally {
      this.loading.delete(a.id);
    }
  }

  destroy() {
    this.texture.destroy();
  }
}

export class SpriteAtlas extends ImageArray {
  readonly sampler: GPUSampler;

  constructor(device: GPUDevice) {
    super(device, 'sprites', SPRITE_SIZE, SPRITE_SIZE, MAX_SPRITES, 3);
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    // full size drawn once, every smaller level box-filtered from the one above (see downsampleRGBA)
    (['soft', 'hard', 'square'] as const).forEach((k, i) => {
      let level = { px: makeBuiltInSprite(k, SPRITE_SIZE), w: SPRITE_SIZE, h: SPRITE_SIZE };
      this.writeLevels(i, (w, h) => {
        while (level.w > w || level.h > h) level = downsampleRGBA(level.px, level.w, level.h);
        return level.px;
      });
    });
  }

  /** Layer for a sprite ref. Unknown or still-loading assets use the soft disc. */
  layer(ref: string | undefined): number {
    if (!ref) return 0;
    if (ref in BUILT_IN) return BUILT_IN[ref];
    return this.layers.get(ref) ?? 0;
  }
}

export const RIBBON_TEX_W = 1024;
export const RIBBON_TEX_H = 256;

export class RibbonTextures extends ImageArray {
  readonly linear: GPUSampler;
  readonly nearest: GPUSampler;

  constructor(device: GPUDevice) {
    super(device, 'ribbon textures', RIBBON_TEX_W, RIBBON_TEX_H, 16, 1);
    this.linear = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'clamp-to-edge', maxAnisotropy: 8 });
    this.nearest = device.createSampler({ magFilter: 'nearest', minFilter: 'nearest', mipmapFilter: 'nearest', addressModeU: 'repeat', addressModeV: 'clamp-to-edge' });
    this.writeLevels(0, (w, h) => new Uint8Array(w * h * 4).fill(255));
  }

  /** Layer (0 = plain white) and width / height of the source image. */
  lookup(ref: string | undefined): { layer: number; aspect: number } {
    if (!ref) return { layer: 0, aspect: 1 };
    const layer = this.layers.get(ref);
    return layer === undefined ? { layer: 0, aspect: 1 } : { layer, aspect: this.aspects.get(ref) ?? 1 };
  }
}
