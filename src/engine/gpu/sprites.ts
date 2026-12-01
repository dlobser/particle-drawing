/**
 * Dot sprites: a 2D texture array. Layers 0-2 are built in (soft disc, hard disc, square).
 * PNG assets (by asset id, from inline data URLs) load asynchronously into further layers.
 * Sprites are white RGB with straight alpha; the shader multiplies by the dot colour.
 */
import type { Asset } from '../../core/types';

export const SPRITE_SIZE = 128;
export const MAX_SPRITES = 16;
const BUILT_IN: Record<string, number> = { soft: 0, hard: 1, square: 2 };

export function makeBuiltInSprite(kind: 'soft' | 'hard' | 'square', size = SPRITE_SIZE): Uint8Array<ArrayBuffer> {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1, v = ((y + 0.5) / size) * 2 - 1;
      const r = Math.hypot(u, v);
      const aa = 2 / size;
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

export class SpriteAtlas {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly sampler: GPUSampler;
  private layers = new Map<string, number>();
  private loading = new Set<string>();
  private next = 3;
  /** Called when an async sprite finished loading (request a redraw). */
  onLoaded?: () => void;

  constructor(private device: GPUDevice) {
    this.texture = device.createTexture({
      label: 'sprites',
      size: [SPRITE_SIZE, SPRITE_SIZE, MAX_SPRITES],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.view = this.texture.createView({ dimension: '2d-array' });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    (['soft', 'hard', 'square'] as const).forEach((k, i) => {
      device.queue.writeTexture(
        { texture: this.texture, origin: [0, 0, i] },
        makeBuiltInSprite(k),
        { bytesPerRow: SPRITE_SIZE * 4, rowsPerImage: SPRITE_SIZE },
        [SPRITE_SIZE, SPRITE_SIZE, 1],
      );
    });
  }

  /** Layer for a sprite ref. Unknown or still-loading assets use the soft disc. */
  layer(ref: string | undefined): number {
    if (!ref) return 0;
    if (ref in BUILT_IN) return BUILT_IN[ref];
    return this.layers.get(ref) ?? 0;
  }

  /** Start loading any image assets not loaded yet. */
  sync(assets: Asset[]) {
    for (const a of assets) {
      if (!a.dataUrl || this.layers.has(a.id) || this.loading.has(a.id)) continue;
      if ((a.mime && !a.mime.startsWith('image/')) || a.dataUrl.startsWith('data:audio/')) continue; // audio and other non-image assets
      if (this.next >= MAX_SPRITES) return;
      this.loading.add(a.id);
      void this.load(a);
    }
  }

  private async load(a: Asset) {
    try {
      const blob = await (await fetch(a.dataUrl!)).blob();
      const bmp = await createImageBitmap(blob, { resizeWidth: SPRITE_SIZE, resizeHeight: SPRITE_SIZE, premultiplyAlpha: 'none' });
      const layer = this.next++;
      this.device.queue.copyExternalImageToTexture({ source: bmp }, { texture: this.texture, origin: [0, 0, layer] }, [SPRITE_SIZE, SPRITE_SIZE, 1]);
      this.layers.set(a.id, layer);
      this.onLoaded?.();
    } catch (e) {
      console.warn(`Sprite ${a.id} failed to load`, e);
    } finally {
      this.loading.delete(a.id);
    }
  }

  destroy() {
    this.texture.destroy();
  }
}
