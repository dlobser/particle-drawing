/** PNG encoding in a worker (falls back to the main thread where workers are unavailable). */
import { encodePng } from './png';

let worker: Worker | null | undefined;
let nextId = 1;
const waiting = new Map<number, { resolve: (b: Uint8Array) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./png.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; png?: Uint8Array; error?: string }>) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.png) w.resolve(e.data.png);
      else w.reject(new Error(e.data.error ?? 'PNG encode failed'));
    };
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.reject(new Error(e.message || 'PNG worker failed'));
      waiting.clear();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Encode RGBA (8- or 16-bit) to PNG. The pixel buffer is transferred (do not reuse it). */
export function encodePngAsync(width: number, height: number, pixels: Uint8Array | Uint16Array, level = 4): Promise<Uint8Array> {
  const w = getWorker();
  if (!w) return Promise.resolve(encodePng(width, height, pixels, { level }));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, width, height, pixels, level }, [pixels.buffer]);
  });
}
