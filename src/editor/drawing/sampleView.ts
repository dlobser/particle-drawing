/**
 * Read one pixel of the rendered view: the engine renders the current frame into an offscreen texture
 * (same size, view and format as the canvas, no onion ghosts) and one texel is copied back. WebGPU
 * canvases do not keep their last frame readable, so reading the canvas itself is not reliable.
 */
import type { RGBA } from '../../core';
import type { Engine } from '../../engine';
import { useEditor } from '../state/editorStore';
import { requestRender } from '../state/session';

let busy = false;

export async function sampleRenderedPixel(engine: Engine, px: number, py: number): Promise<RGBA | null> {
  if (busy) return null;
  const { device, format, canvas } = engine;
  const w = canvas.width, h = canvas.height;
  const x = Math.floor(px), y = Math.floor(py);
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  busy = true;
  let tex: GPUTexture | null = null;
  let buf: GPUBuffer | null = null;
  try {
    tex = device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const st = useEditor.getState();
    engine.renderFrame(st.frame, { view: st.view, target: { view: tex.createView(), width: w, height: h }, ghosts: false });
    buf = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: tex, origin: [x, y, 0] }, { buffer: buf, bytesPerRow: 256 }, [1, 1, 1]);
    device.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ);
    const b = new Uint8Array(buf.getMappedRange().slice(0, 4));
    buf.unmap();
    return pixelToRgba(b, format);
  } catch (err) {
    console.warn('[eyedropper] could not read the view', err);
    return null;
  } finally {
    tex?.destroy();
    buf?.destroy();
    busy = false;
    requestRender(); // the offscreen render replaced the engine's last-frame picking data
  }
}

/** Texel bytes -> straight-alpha RGBA 0..1 (canvas formats are rgba8unorm or bgra8unorm, premultiplied). */
export function pixelToRgba(b: ArrayLike<number>, format: string): RGBA {
  const bgra = format.startsWith('bgra');
  let r = (bgra ? b[2] : b[0]) / 255, g = b[1] / 255, bl = (bgra ? b[0] : b[2]) / 255;
  const a = b[3] / 255;
  if (a > 0 && a < 1) {
    r = Math.min(1, r / a);
    g = Math.min(1, g / a);
    bl = Math.min(1, bl / a);
  }
  return [r, g, bl, 1];
}
