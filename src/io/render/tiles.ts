/**
 * Tiled rendering: an output larger than the GPU texture limit (or a supersampled one) is rendered as
 * tiles. Each tile is a normal engine render with a 2D view transform that zooms and pans the frame
 * so the tile's part of the picture fills the target. The engine's view fits the project frame with
 * a margin (FIT_MARGIN); the zoom here cancels it, so output px map 1:1 to the frame (aspect fit,
 * centred, when the output aspect differs from the project's).
 */
import { FIT_MARGIN, type ViewTransform } from '../../engine/camera';

export interface Tile {
  /** Output pixel rectangle. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Split width x height into tiles no larger than maxTile (output px). */
export function planTiles(width: number, height: number, maxTile: number): Tile[] {
  const m = Math.max(16, Math.floor(maxTile));
  const nx = Math.ceil(width / m), ny = Math.ceil(height / m);
  const tw = Math.ceil(width / nx), th = Math.ceil(height / ny);
  const tiles: Tile[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = i * tw, y = j * th;
      tiles.push({ x, y, w: Math.min(tw, width - x), h: Math.min(th, height - y) });
    }
  }
  return tiles;
}

/** Output px per project-frame px (aspect fit). */
export const outputScale = (outW: number, outH: number, frameW: number, frameH: number) => Math.min(outW / frameW, outH / frameH);

/**
 * View transform for rendering `tile` of an outW x outH output into a canvas of
 * (tile.w * ss) x (tile.h * ss) pixels.
 */
export function tileView(tile: Tile, outW: number, outH: number, frameW: number, frameH: number, ss = 1): ViewTransform {
  const cw = tile.w * ss, ch = tile.h * ss;
  const k = outputScale(outW, outH, frameW, frameH) * ss; // canvas px per frame px
  const fit = Math.min(cw / frameW, ch / frameH) * FIT_MARGIN; // what the engine applies at zoom 1
  // picture centre (output centre) relative to the tile centre, in canvas px (y down)
  const panX = (outW / 2 - (tile.x + tile.w / 2)) * ss;
  const panY = (outH / 2 - (tile.y + tile.h / 2)) * ss;
  return { panX, panY, zoom: k / fit, rotation: 0, flip: false };
}
