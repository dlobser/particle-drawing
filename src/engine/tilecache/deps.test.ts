import { describe, expect, it } from 'vitest';
import { HotTracker, Hasher, longestPrefix, planRuns, runKey, viewDeltaExact, type CacheStroke } from './deps';

const S = (id: string, o: Partial<CacheStroke> = {}): CacheStroke => ({ id, hash: 'h' + id, hot: false, blendSafe: true, frameDependent: false, cost: 50000, ...o });
const shape = (runs: ReturnType<typeof planRuns>) => runs.map((r) => `${r.kind[0]}:${r.ids.join('')}`).join(' ');

describe('Hasher', () => {
  it('is stable and sensitive to every input', () => {
    const a = new Hasher().str('k1').floats(new Float32Array([1, 2, 3])).u32(7).hex();
    expect(new Hasher().str('k1').floats(new Float32Array([1, 2, 3])).u32(7).hex()).toBe(a);
    expect(new Hasher().str('k1').floats(new Float32Array([1, 2, 3.0001])).u32(7).hex()).not.toBe(a);
    expect(new Hasher().str('k2').floats(new Float32Array([1, 2, 3])).u32(7).hex()).not.toBe(a);
    expect(new Hasher().str('k1').floats(new Float32Array([1, 2, 3])).u32(8).hex()).not.toBe(a);
    expect(a).toHaveLength(16);
  });
  it('hashes plain number arrays by value (float64 bits)', () => {
    expect(new Hasher().floats([0.1, 0.2]).hex()).toBe(new Hasher().floats([0.1, 0.2]).hex());
    expect(new Hasher().floats([0.1, 0.2]).hex()).not.toBe(new Hasher().floats([0.1, 0.20000001]).hex());
  });
  it('separates string boundaries', () => {
    expect(new Hasher().str('ab').str('c').hex()).not.toBe(new Hasher().str('a').str('bc').hex());
  });
});

describe('planRuns', () => {
  it('caches a layer with nothing changing as one run', () => {
    expect(shape(planRuns([S('a'), S('b'), S('c')], { isolated: false }))).toBe('c:abc');
  });
  it('splits around a stroke being edited: below image, live, above image', () => {
    expect(shape(planRuns([S('a'), S('b', { hot: true }), S('c')], { isolated: false }))).toBe('c:a l:b c:c');
  });
  it('a new stroke on top leaves the run under it untouched', () => {
    const before = planRuns([S('a'), S('b')], { isolated: false });
    const after = planRuns([S('a'), S('b'), S('n', { hot: true })], { isolated: false });
    expect(shape(after)).toBe('c:ab l:n');
    expect(runKey(0, after[0], 5)).toBe(runKey(0, before[0], 5));
  });
  it('keeps non-normal blends live unless at the bottom of an isolated layer', () => {
    expect(shape(planRuns([S('a', { blendSafe: false }), S('b')], { isolated: false }))).toBe('l:a c:b');
    expect(shape(planRuns([S('a', { blendSafe: false }), S('b')], { isolated: true }))).toBe('c:ab');
    expect(shape(planRuns([S('a'), S('b', { hot: true }), S('c', { blendSafe: false })], { isolated: true }))).toBe('c:a l:bc');
  });
  it('splits animated strokes from still ones so still runs hit on every frame', () => {
    const runs = planRuns([S('a'), S('b', { frameDependent: true }), S('c')], { isolated: false });
    expect(shape(runs)).toBe('c:a c:b c:c');
    expect(runKey(0, runs[0], 1)).toBe(runKey(0, runs[0], 2));
    expect(runKey(0, runs[1], 1)).not.toBe(runKey(0, runs[1], 2));
  });
  it('merges cached neighbours past the run limit, then demotes the cheapest', () => {
    const many = [S('a'), S('b', { frameDependent: true }), S('c'), S('d', { frameDependent: true }), S('e')];
    const merged = planRuns(many, { isolated: false, maxRuns: 2 });
    expect(shape(merged)).toBe('c:abcde');
    expect(merged[0].frameDependent).toBe(true);
    const split = [S('a'), S('x', { hot: true }), S('b', { cost: 10 }), S('y', { hot: true }), S('c')];
    expect(shape(planRuns(split, { isolated: false, maxRuns: 2 }))).toBe('c:a l:xby c:c');
  });
  it('draws runs cheaper than the minimum live', () => {
    expect(shape(planRuns([S('a', { cost: 5 }), S('b', { hot: true }), S('c')], { isolated: false, minRunCost: 1000 }))).toBe('l:ab c:c');
  });
  it('never caches a stroke without a hash', () => {
    expect(shape(planRuns([S('a', { hash: '' }), S('b')], { isolated: false }))).toBe('l:a c:b');
  });
});

describe('run keys and dependency invalidation', () => {
  const key = (strokes: CacheStroke[]) => runKey(0, planRuns(strokes, { isolated: false })[0], 0);
  it('change of one member hash (look, curve, force, transform...) changes only runs containing it', () => {
    const base = [S('a'), S('b'), S('c')];
    const edited = [S('a'), S('b', { hash: 'hb2' }), S('c')];
    expect(key(edited)).not.toBe(key(base));
    // with b live while edited, the run below it keeps its key across the edit
    const live1 = planRuns([S('a'), S('b', { hot: true }), S('c')], { isolated: false });
    const live2 = planRuns([S('a'), S('b', { hot: true, hash: 'hb3' }), S('c')], { isolated: false });
    expect(runKey(0, live1[0], 0)).toBe(runKey(0, live2[0], 0));
    expect(runKey(0, live1[2], 0)).toBe(runKey(0, live2[2], 0));
  });
  it('depends on the layer and on the order', () => {
    expect(runKey(1, planRuns([S('a')], { isolated: false })[0], 0)).not.toBe(runKey(0, planRuns([S('a')], { isolated: false })[0], 0));
    expect(key([S('b'), S('a')])).not.toBe(key([S('a'), S('b')]));
  });
});

describe('longestPrefix (incremental composite)', () => {
  it('finds the longest proper prefix', () => {
    expect(longestPrefix(['a', 'b', 'c'], [['a'], ['a', 'b'], ['x', 'b'], ['a', 'b', 'c']])).toBe(1);
    expect(longestPrefix(['a', 'b'], [['b'], ['a', 'c']])).toBe(-1);
    expect(longestPrefix(['a'], [['a']])).toBe(-1);
  });
});

describe('HotTracker', () => {
  it('marks commands hot and cools down', () => {
    const t = new HotTracker(400);
    t.mark(['a'], 1000);
    expect(t.isHot('a', 1200)).toBe(true);
    expect(t.isHot('a', 1401)).toBe(false);
    expect(t.nextCooldown(1000)).toBe(1400);
    expect(t.invalidations).toBe(1);
  });
  it('a hash change on the same frame is an edit; on another frame it is animation', () => {
    const t = new HotTracker(400);
    expect(t.observe('a', 'h1', 3, 0)).toBe(false);
    expect(t.observe('a', 'h2', 4, 10)).toBe(false); // played to frame 4
    expect(t.observe('a', 'h3', 4, 20)).toBe(true); // edited on frame 4
    expect(t.observe('a', 'h3', 4, 500)).toBe(false); // settled
  });
  it('forgets deleted strokes', () => {
    const t = new HotTracker(400);
    t.mark(['a', 'b'], 0);
    t.retain(new Set(['b']));
    expect(t.isHot('a', 1)).toBe(false);
    expect(t.isHot('b', 1)).toBe(true);
  });
});

describe('viewDeltaExact', () => {
  const T = (tx: number, ty: number, k = 1) => [k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1, 0, tx, ty, 0, 1];
  it('accepts whole-pixel pans inside the margin', () => {
    expect(viewDeltaExact(T(0, 0), 1000, 500, 1.2, 1.2)).toBe(true);
    expect(viewDeltaExact(T(10 / 500, -4 / 250), 1000, 500, 1.2, 1.2)).toBe(true);
  });
  it('rejects zoom, sub-pixel pans and pans past the margin', () => {
    expect(viewDeltaExact(T(0, 0, 1.01), 1000, 500, 1.2, 1.2)).toBe(false);
    expect(viewDeltaExact(T(0.5 / 500, 0), 1000, 500, 1.2, 1.2)).toBe(false);
    expect(viewDeltaExact(T(0.3, 0), 1000, 500, 1.2, 1.2)).toBe(false);
  });
});

describe('smeared targets in the cache plan', () => {
  it('every stroke lands in exactly one run; smeared (frame-dependent) targets get their own cached run', () => {
    const strokes = [S('a', { frameDependent: true }), S('b', { frameDependent: true }), S('c'), S('d'), S('e', { frameDependent: true })];
    const runs = planRuns(strokes, { isolated: false, maxRuns: 8, minRunCost: 12000 });
    expect(shape(runs)).toBe('c:ab c:cd c:e');
    expect(runs.map((r) => r.frameDependent)).toEqual([true, false, true]);
    expect(runs.flatMap((r) => r.ids).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    // adjacent cached runs have distinct content keys (two images, not one)
    expect(new Set(runs.map((r) => runKey(0, r, 3))).size).toBe(3);
  });

  it('a hot smeared target draws live while its neighbours stay cached, and nothing is dropped', () => {
    const runs = planRuns([S('a'), S('t', { hot: true, frameDependent: true }), S('b')], { isolated: false, maxRuns: 8 });
    expect(shape(runs)).toBe('c:a l:t c:b');
  });
});
