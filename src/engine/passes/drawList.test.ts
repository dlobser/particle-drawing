import { describe, expect, it } from 'vitest';
import type { StyleItem } from '../styles/registry';
import { IMAGE_GROUP, assignDrawGroups, groupsByLayer, itemsByType, runsByGroup, type OrderedItem } from './drawList';

const item = (strokeId: string, layerIndex: number): StyleItem => ({
  strokeId, seed: 1, layerIndex, sampleOffset: 0, sampleCount: 8, length: 10, meanWidth: 1, meanDensity: 1,
  style: { type: 'x' }, lookId: 'lk', model: new Float32Array(16),
});

describe('draw groups', () => {
  it('interleaves stacked styles per stroke and merges consecutive same-type runs', () => {
    // two strokes, each with a ribbon core then a particle haze, then two plain particle strokes
    const ordered: OrderedItem[] = [
      { type: 'ribbon', blend: 'normal', item: item('a', 0) },
      { type: 'particles', blend: 'normal', item: item('a', 0) },
      { type: 'ribbon', blend: 'normal', item: item('b', 0) },
      { type: 'particles', blend: 'normal', item: item('b', 0) },
      { type: 'particles', blend: 'normal', item: item('c', 0) },
      { type: 'particles', blend: 'add', item: item('d', 0) },
      { type: 'particles', blend: 'add', item: item('e', 1) },
    ];
    const groups = assignDrawGroups(ordered);
    expect(groups.map((g) => `${g.type}:${g.blend}:${g.count}`)).toEqual([
      'ribbon:normal:1', 'particles:normal:1', 'ribbon:normal:1', 'particles:normal:2', 'particles:add:1', 'particles:add:1',
    ]);
    // b's ribbon (group 2) draws after a's particles (group 1): the next stroke covers the haze
    expect(ordered[2].item.group).toBeGreaterThan(ordered[1].item.group!);
    const byLayer = groupsByLayer(groups);
    expect(byLayer.get(0)!.length).toBe(5);
    expect(byLayer.get(1)!.length).toBe(1);
    // each renderer sees its items in global order, one contiguous instance run per group
    const parts = itemsByType(ordered).get('particles')!;
    const runs = runsByGroup(parts, [10, 20, 30, 40, 50]);
    expect(runs.get(1)).toEqual({ first: 0, count: 10, item: 0 });
    expect(runs.get(3)).toEqual({ first: 10, count: 50, item: 1 });
    expect(runs.get(4)).toEqual({ first: 60, count: 40, item: 3 });
  });
});

describe('image cache markers', () => {
  it('two cached runs next to each other are two groups (each image draws; smeared targets cached on their own)', () => {
    const ordered: OrderedItem[] = [
      { type: IMAGE_GROUP, blend: 'normal', item: item('animated-run', 0) },
      { type: IMAGE_GROUP, blend: 'normal', item: item('static-run', 0) },
      { type: 'particles', blend: 'normal', item: item('live', 0) },
      { type: IMAGE_GROUP, blend: 'normal', item: item('top-run', 0) },
    ];
    const groups = assignDrawGroups(ordered);
    expect(groups.map((g) => g.type)).toEqual([IMAGE_GROUP, IMAGE_GROUP, 'particles', IMAGE_GROUP]);
    // the engine maps group index -> image: every marker needs its own index
    expect(new Set(ordered.map((o) => o.item.group)).size).toBe(4);
  });
});
