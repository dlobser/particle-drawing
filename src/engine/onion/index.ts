/**
 * Onion skin. The editor installs a source (settings + active layer); the engine asks it on every
 * viewport render. Ghosts are only ever drawn into the canvas: renderFrame with a `target` (exports,
 * thumbnails, tests) or with `ghosts: false` never includes them.
 */
import type { Id, PDDocument } from '../../core/types';
import type { OnionSettings } from './plan';

export * from './plan';
export { OnionGhosts, ghostItems, GHOST_DOT_BUDGET } from './ghosts';

export interface OnionRequest {
  settings: OnionSettings;
  activeLayerId?: Id;
}

export type OnionSource = (doc: PDDocument, frame: number) => OnionRequest | null;

let source: OnionSource | null = null;

/** Install (or clear with null) the function that tells the engine what onion skin to show. */
export function setOnionSource(fn: OnionSource | null): void {
  source = fn;
}

export function getOnionSource(): OnionSource | null {
  return source;
}
