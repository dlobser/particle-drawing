/** Image store eviction (playback frame cache): never serves another frame's image, never drops one in use. */
import { beforeAll, describe, expect, it } from 'vitest';
import { ImageStore } from './store';

class FakeTex {
  destroyed = false;
  createView() {
    return {} as GPUTextureView;
  }
  destroy() {
    this.destroyed = true;
  }
}
const device = { createTexture: () => new FakeTex() } as unknown as GPUDevice;

beforeAll(() => {
  (globalThis as Record<string, unknown>).GPUTextureUsage ??= { RENDER_ATTACHMENT: 16, TEXTURE_BINDING: 4, COPY_SRC: 1, COPY_DST: 2 };
});

const make = (s: ImageStore, content: string) =>
  s.create({ content, cam: 'c', view2d: new Float32Array(16), viewKey: 'v', members: [content], layerIndex: 0, width: 10, height: 10, ex: 1, ey: 1 });

describe('ImageStore eviction', () => {
  it('evicts least recently used frames past the budget and never returns a stale frame', () => {
    const s = new ImageStore(device, 'rgba8unorm', 400 * 5); // 5 images of 10x10x4
    const keys: string[] = [];
    for (let f = 0; f < 240; f++) {
      s.frame();
      const k = `run|frame${f}`;
      keys.push(k);
      expect(s.get(k, 'c', 'v')).toBeUndefined(); // a new frame is never served an old image
      const img = make(s, k);
      expect(s.get(k, 'c', 'v')).toBe(img);
      expect((img.tex as unknown as FakeTex).destroyed).toBe(false);
      expect(s.stats.bytes).toBeLessThanOrEqual(400 * 5);
    }
    // only the newest frames remain, each under its own key
    for (const k of keys.slice(0, 235)) expect(s.get(k, 'c', 'v')).toBeUndefined();
    for (const k of keys.slice(235)) expect(s.get(k, 'c', 'v')?.content).toBe(k);
  });

  it('keeps images used in the current frame even over budget', () => {
    const s = new ImageStore(device, 'rgba8unorm', 400);
    s.frame();
    const a = make(s, 'a');
    const b = make(s, 'b');
    expect(s.get('a', 'c', 'v')).toBe(a);
    expect(s.get('b', 'c', 'v')).toBe(b);
  });
});
