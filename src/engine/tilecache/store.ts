/**
 * GPU images of the automatic image cache (see deps.ts). One image per (run content key, camera key,
 * 2D view): a canvas-sized picture plus a margin on every side, in the canvas format, premultiplied.
 * LRU within a memory budget (the playback frame cache is simply "more keys"); images used in the
 * current frame are never evicted.
 */
export interface CacheImage {
  /** Run content key (layer + member hashes [+ frame]). */
  content: string;
  /** Camera key: camera matrices without the 2D view, canvas size, passes, global epoch. */
  cam: string;
  /** 2D view matrix (canvas NDC) the image was rendered with. */
  view2d: Float32Array;
  viewKey: string;
  /** Member dependency hashes in draw order (incremental composite looks for prefixes). */
  members: string[];
  layerIndex: number;
  tex: GPUTexture;
  view: GPUTextureView;
  width: number;
  height: number;
  /** Image half extent in canvas NDC (1 + margin), per axis. */
  ex: number;
  ey: number;
  used: number;
}

export interface StoreStats {
  images: number;
  bytes: number;
}

export class ImageStore {
  private images = new Map<string, CacheImage>();
  private tick = 0;
  constructor(private device: GPUDevice, readonly format: GPUTextureFormat, public budgetBytes = 512 * 1024 * 1024) {}

  frame(): void {
    this.tick++;
  }

  static fullKey(content: string, cam: string, viewKey: string): string {
    return `${content}|${cam}|${viewKey}`;
  }

  get(content: string, cam: string, viewKey: string): CacheImage | undefined {
    const img = this.images.get(ImageStore.fullKey(content, cam, viewKey));
    if (img) img.used = this.tick;
    return img;
  }

  /** The most recently used image of this content and camera under any 2D view (shown transformed). */
  anyView(content: string, cam: string): CacheImage | undefined {
    let best: CacheImage | undefined;
    for (const img of this.images.values()) if (img.content === content && img.cam === cam && (!best || img.used > best.used)) best = img;
    if (best) best.used = this.tick;
    return best;
  }

  /** Images of a layer under this camera and view (prefix candidates for an incremental composite). */
  sameView(layerIndex: number, cam: string, viewKey: string): CacheImage[] {
    const out: CacheImage[] = [];
    for (const img of this.images.values()) if (img.layerIndex === layerIndex && img.cam === cam && img.viewKey === viewKey) out.push(img);
    return out;
  }

  create(o: Omit<CacheImage, 'tex' | 'view' | 'used'>): CacheImage {
    const tex = this.device.createTexture({
      label: 'image cache',
      size: { width: o.width, height: o.height },
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
    });
    const img: CacheImage = { ...o, tex, view: tex.createView(), used: this.tick };
    const k = ImageStore.fullKey(o.content, o.cam, o.viewKey);
    this.images.get(k)?.tex.destroy();
    this.images.set(k, img);
    this.evict();
    return img;
  }

  /** Drop images of other cameras / views for a content key once a fresh one exists (refined view). */
  dropStaleViews(content: string, cam: string, keepViewKey: string): void {
    for (const [k, img] of this.images) {
      if (img.content === content && img.cam === cam && img.viewKey !== keepViewKey && img.used !== this.tick) {
        img.tex.destroy();
        this.images.delete(k);
      }
    }
  }

  get stats(): StoreStats {
    let bytes = 0;
    for (const img of this.images.values()) bytes += img.width * img.height * 4;
    return { images: this.images.size, bytes };
  }

  private evict(): void {
    let bytes = this.stats.bytes;
    if (bytes <= this.budgetBytes) return;
    const old = [...this.images.entries()].filter(([, i]) => i.used !== this.tick).sort((a, b) => a[1].used - b[1].used);
    for (const [k, img] of old) {
      if (bytes <= this.budgetBytes) break;
      bytes -= img.width * img.height * 4;
      img.tex.destroy();
      this.images.delete(k);
    }
  }

  clear(): void {
    for (const img of this.images.values()) img.tex.destroy();
    this.images.clear();
  }

  destroy(): void {
    this.clear();
  }
}
