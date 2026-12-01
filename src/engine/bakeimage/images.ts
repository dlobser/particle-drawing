/**
 * GPU side of bakes: rgba16float premultiplied images, one per (bake, content key). A range bake has
 * one image per distinct picture (frames whose content is identical share one). LRU within a memory
 * budget; evicted images are simply re-rendered when needed.
 */
import type { Id } from '../../core/types';

export interface BakeImage {
  bakeId: Id;
  /** Content (+ camera for view bakes) key the image was rendered for. */
  key: string;
  tex: GPUTexture;
  view: GPUTextureView;
  width: number;
  height: number;
  /** View bakes: frame-NDC half extent of the image (1 + 2 x margin). Surface bakes: card matrix (local quad -> world). */
  extent?: number;
  card?: Float32Array;
  used: number;
}

export const BAKE_FORMAT: GPUTextureFormat = 'rgba16float';
const BYTES_PER_TEXEL = 8;

export class BakeImages {
  private images = new Map<string, BakeImage>();
  private tick = 0;
  constructor(private device: GPUDevice, public budgetBytes = 1536 * 1024 * 1024) {}

  frame(): void {
    this.tick++;
  }

  get(bakeId: Id, key: string): BakeImage | undefined {
    const img = this.images.get(`${bakeId}|${key}`);
    if (img) img.used = this.tick;
    return img;
  }

  /** Any image of this bake (used to tell "stale" from "never rendered"). */
  hasAny(bakeId: Id): boolean {
    for (const img of this.images.values()) if (img.bakeId === bakeId) return true;
    return false;
  }

  create(bakeId: Id, key: string, width: number, height: number): BakeImage {
    const tex = this.device.createTexture({
      label: `bake ${bakeId}`,
      size: { width, height },
      format: BAKE_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    const img: BakeImage = { bakeId, key, tex, view: tex.createView(), width, height, used: this.tick };
    this.images.set(`${bakeId}|${key}`, img);
    this.evict();
    return img;
  }

  /** Drop every image of bakes not in `keep` (Unbake, deleted records). */
  retain(keep: Set<Id>): void {
    for (const [k, img] of this.images) {
      if (!keep.has(img.bakeId)) {
        img.tex.destroy();
        this.images.delete(k);
      }
    }
  }

  /** Drop all images of one bake except `keepKey`. */
  dropOthers(bakeId: Id, keepKeys: Set<string>): void {
    for (const [k, img] of this.images) {
      if (img.bakeId === bakeId && !keepKeys.has(img.key)) {
        img.tex.destroy();
        this.images.delete(k);
      }
    }
  }

  get bytes(): number {
    let b = 0;
    for (const img of this.images.values()) b += img.width * img.height * BYTES_PER_TEXEL;
    return b;
  }

  private evict(): void {
    let bytes = this.bytes;
    if (bytes <= this.budgetBytes) return;
    const old = [...this.images.entries()].filter(([, i]) => i.used !== this.tick).sort((a, b) => a[1].used - b[1].used);
    for (const [k, img] of old) {
      if (bytes <= this.budgetBytes) break;
      bytes -= img.width * img.height * BYTES_PER_TEXEL;
      img.tex.destroy();
      this.images.delete(k);
    }
  }

  destroy(): void {
    for (const img of this.images.values()) img.tex.destroy();
    this.images.clear();
  }
}
