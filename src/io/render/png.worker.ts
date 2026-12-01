/** Worker: encodes PNGs off the main thread (16-bit and 8-bit). */
import { encodePng } from './png';

interface Req {
  id: number;
  width: number;
  height: number;
  pixels: Uint8Array | Uint16Array;
  level?: number;
}

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, width, height, pixels, level } = e.data;
  try {
    const png = encodePng(width, height, pixels, { level });
    (self as unknown as Worker).postMessage({ id, png }, [png.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
