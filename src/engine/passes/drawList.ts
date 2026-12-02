/**
 * Global draw order and draw groups (pure). The engine lists items in the order they must reach the
 * screen: layers in order; inside a layer strokes in order (or back to front); per stroke the Look's
 * styles in stack order, each style over all of the stroke's copies. Consecutive items with the same
 * layer, style type and blend mode merge into one draw group = one instanced draw. A stroke carrying
 * a ribbon and a particle style therefore costs two draws, and the next stroke's ribbon covers this
 * stroke's particles, as the stack says.
 */
import type { StyleItem } from '../styles/registry';

export interface OrderedItem {
  type: string;
  blend: string;
  item: StyleItem;
}

export interface DrawGroup {
  index: number;
  layerIndex: number;
  type: string;
  blend: string;
  /** Items in this group. */
  count: number;
}

/** Draw group type of an image cache run (never a registered style). */
export const IMAGE_GROUP = '__image__';

/**
 * Assign `item.group` in place and return the groups in draw order. Image cache markers never merge: each
 * one is its own group (one image per group), so two cached runs next to each other both draw.
 */
export function assignDrawGroups(ordered: OrderedItem[]): DrawGroup[] {
  const groups: DrawGroup[] = [];
  let cur: DrawGroup | null = null;
  for (const o of ordered) {
    const li = o.item.layerIndex;
    if (!cur || cur.layerIndex !== li || cur.type !== o.type || cur.blend !== o.blend || o.type === IMAGE_GROUP) {
      cur = { index: groups.length, layerIndex: li, type: o.type, blend: o.blend, count: 0 };
      groups.push(cur);
    }
    cur.count++;
    o.item.group = cur.index;
  }
  return groups;
}

/** Items per style type, keeping the global order (what each renderer's prepare receives). */
export function itemsByType(ordered: OrderedItem[]): Map<string, StyleItem[]> {
  const m = new Map<string, StyleItem[]>();
  for (const o of ordered) {
    let list = m.get(o.type);
    if (!list) m.set(o.type, (list = []));
    list.push(o.item);
  }
  return m;
}

/** Groups per layer index, in draw order. */
export function groupsByLayer(groups: DrawGroup[]): Map<number, DrawGroup[]> {
  const m = new Map<number, DrawGroup[]>();
  for (const g of groups) {
    let list = m.get(g.layerIndex);
    if (!list) m.set(g.layerIndex, (list = []));
    list.push(g);
  }
  return m;
}

/**
 * Instance runs a renderer encodes: consecutive items of one group occupy one contiguous instance
 * range because the renderer lays out instances in item order. `counts[i]` = instances of item i.
 */
export function runsByGroup(items: StyleItem[], counts: number[]): Map<number, { first: number; count: number; item: number }> {
  const runs = new Map<number, { first: number; count: number; item: number }>();
  let first = 0;
  items.forEach((it, i) => {
    const g = it.group ?? -1;
    const r = runs.get(g);
    if (r) r.count += counts[i];
    else runs.set(g, { first, count: counts[i], item: i });
    first += counts[i];
  });
  return runs;
}
