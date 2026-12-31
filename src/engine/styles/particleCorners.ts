/**
 * Corners of a particle style item for round joins (particleEnds.ts detectCorners), cached per baked sample
 * array and bake version. The live stroke (bakeVersion -1) is re-scanned every prepare: it grows, and the scan
 * is linear in its samples.
 */
import { readParam } from '../../core/properties/resolve';
import { bandRadius, detectCorners, type Corner } from './particleEnds';
import type { StyleItem } from './registry';

const OWNER = 'style:particles';
const cache = new WeakMap<Float32Array, { version: number; count: number; window: number; corners: Corner[] }>();

/** Corner detection window: half the band's mean half extent (turns within it are corners), at least 2 units. */
export function cornerWindow(item: StyleItem): number {
  const sc = (Number(readParam<number>(item.style, OWNER, 'scatter')) || 0) * (item.unitScale && item.unitScale > 0 ? item.unitScale : 1);
  const ga = Number(readParam<number>(item.style, OWNER, 'grain.amount')) || 0;
  const d = item.bakedData;
  let R = 0.5 * Math.max(0, item.meanWidth) + sc * ga;
  if (d && item.sampleCount > 0) R = Math.max(R, bandRadius(d, Math.floor(item.sampleCount / 2), sc, ga));
  // quantised, so small changes of scatter do not re-scan
  return Math.max(2, Math.round(Math.max(0, R) * 0.5 * 4) / 4);
}

export function cornersForItem(item: StyleItem): Corner[] {
  if (readParam<string>(item.style, OWNER, 'join') === 'sharp') return [];
  const d = item.bakedData;
  if (!d || item.sampleCount < 4 || !(item.length > 0)) return [];
  const window = cornerWindow(item);
  const version = item.bakeVersion ?? -1;
  if (version >= 0) {
    const hit = cache.get(d);
    if (hit && hit.version === version && hit.count === item.sampleCount && hit.window === window) return hit.corners;
  }
  const corners = detectCorners(d, item.sampleCount, item.length, window);
  if (version >= 0) cache.set(d, { version, count: item.sampleCount, window, corners });
  return corners;
}
