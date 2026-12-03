/**
 * Which keyed stroke properties change the baked samples. Rigid transforms are drawn through the
 * model matrix (vertex stage) and draw-on / dashes through the per-stroke parameter block, so a
 * stroke whose only animated properties are those is never re-baked. Anything else that is keyed
 * (curve points, channels, colour, unknown future paths) feeds a fingerprint; the stroke re-bakes
 * only when that fingerprint changes between frames.
 */
import { getByPath } from '../../core/path';
import { driverGraph } from '../../core/drivers/graph';
import type { Id, PDDocument, Stroke } from '../../core/types';

/** Top-level stroke fields that never affect the bake. */
export const NON_BAKE_FIELDS = new Set(['transform', 'reveal', 'dash', 'visible', 'name', 'tag', 'locked', 'look', 'lookOverrides', 'group']);

export function isBakeAffectingPath(path: string): boolean {
  const head = path.split('.')[0];
  // shape keys (`shape` track) re-bake through the evaluated stroke's `__bakeKey` (hash of the shape)
  return !NON_BAKE_FIELDS.has(head) && path !== 'shape';
}

const pathCache = new WeakMap<object, Map<Id, string[]>>();

/** Keyed, bake-affecting paths per stroke id (cached per scene/frame object). */
export function bakeAffectingTrackPaths(doc: PDDocument, cacheKey: object): Map<Id, string[]> {
  let m = pathCache.get(cacheKey);
  if (m) return m;
  m = new Map();
  for (const t of doc.tracks) {
    if (!t.keys.length || t.mute === true || !isBakeAffectingPath(t.path)) continue;
    let list = m.get(t.target);
    if (!list) m.set(t.target, (list = []));
    list.push(t.path);
  }
  // driven properties (core/drivers) feed the fingerprint like keyed ones
  if (doc.drivers?.length) {
    for (const n of driverGraph(doc).nodes.values()) {
      if (!isBakeAffectingPath(n.path)) continue;
      let list = m.get(n.target);
      if (!list) m.set(n.target, (list = []));
      if (!list.includes(n.path)) list.push(n.path);
    }
  }
  pathCache.set(cacheKey, m);
  return m;
}

/** Fingerprint of the evaluated values that feed the bake ('' = nothing keyed affects it). */
export function bakeFingerprint(stroke: Stroke, paths: string[] | undefined): string {
  if (!paths || !paths.length) return '';
  let out = '';
  for (const p of paths) {
    const v = getByPath(stroke, p);
    out += p + '=' + (typeof v === 'number' ? v.toPrecision(9) : JSON.stringify(v)) + ';';
  }
  return out;
}
