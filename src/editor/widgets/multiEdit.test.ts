import { describe, expect, it } from 'vitest';
import { createDocument, DocStore, type Stroke } from '../../core';
import { docStore } from '../state/session';
import { editMany, hueDelta, keepAlpha, meanOf, SetManyCommand, setMany, sharedKeyState, sharedValue, shiftHue } from './multiEdit';

const mk = (id: string, color: number[]): Stroke => ({ id, kind: 'ink', surface: 's', look: 'l', color: color as Stroke['color'], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {} });

describe('shared / mixed values', () => {
  it('detects shared and mixed numbers, colours and booleans', () => {
    expect(sharedValue([1, 1, 1])).toMatchObject({ mixed: false, value: 1 });
    expect(sharedValue([1, 2, 1])).toMatchObject({ mixed: true, value: 1, distinct: [1, 2] });
    expect(sharedValue([[1, 0, 0, 1], [1, 0, 0, 1]]).mixed).toBe(false);
    expect(sharedValue([[1, 0, 0, 1], [1, 0, 0, 0.5]]).mixed).toBe(true);
    expect(sharedValue([true, false]).mixed).toBe(true);
    expect(sharedValue([]).mixed).toBe(false);
    expect(sharedValue([0.1 + 0.2, 0.3]).mixed).toBe(false);
  });
  it('limits distinct values and averages', () => {
    expect(sharedValue([1, 2, 3, 4, 5, 6], 3).distinct).toEqual([1, 2, 3]);
    expect(meanOf([1, 2, 3])).toBe(2);
  });
  it('key states', () => {
    expect(sharedKeyState(['key', 'key'])).toBe('key');
    expect(sharedKeyState(['key', 'none'])).toBe('mixed');
  });
});

describe('colour helpers', () => {
  it('keeps each alpha when setting a colour', () => {
    expect(keepAlpha([0, 1, 0, 1], [1, 0, 0, 0.25])).toEqual([0, 1, 0, 0.25]);
  });
  it('shifts hue only, keeping saturation, value and alpha', () => {
    const a = shiftHue([1, 0, 0, 0.5], 120); // red -> green
    expect(a[0]).toBeCloseTo(0);
    expect(a[1]).toBeCloseTo(1);
    expect(a[3]).toBe(0.5);
    const dim = shiftHue([0.5, 0.25, 0.25, 1], 120); // desaturated dark red keeps its look
    expect(Math.max(dim[0], dim[1], dim[2])).toBeCloseTo(0.5);
    expect(Math.min(dim[0], dim[1], dim[2])).toBeCloseTo(0.25);
  });
  it('hue delta wraps', () => {
    expect(hueDelta([1, 0, 0], [0, 1, 0])).toBeCloseTo(120);
    expect(hueDelta([1, 0, 0], [0, 0, 1])).toBeCloseTo(-120);
  });
});

describe('SetManyCommand', () => {
  const setup = () => {
    const doc = createDocument();
    doc.strokes.push(mk('a', [1, 0, 0, 1]), mk('b', [0, 1, 0, 0.5]), mk('c', [0, 0, 1, 1]));
    return new DocStore(doc);
  };
  const entries = ['a', 'b', 'c'].map((target) => ({ target, path: 'color' }));

  it('sets all targets and undoes all in one step', () => {
    const store = setup();
    store.execute(setMany(entries, [[1, 1, 1, 1], [1, 1, 1, 0.5], [1, 1, 1, 1]], 'Colour'));
    expect(store.doc.strokes.map((s) => s.color[0])).toEqual([1, 1, 1]);
    expect(store.history.entries).toHaveLength(1);
    store.undo();
    expect(store.doc.strokes.map((s) => s.color)).toEqual([[1, 0, 0, 1], [0, 1, 0, 0.5], [0, 0, 1, 1]]);
    store.redo();
    expect(store.doc.strokes[1].color).toEqual([1, 1, 1, 0.5]);
  });

  it('emits one change for all targets', () => {
    const store = setup();
    let events = 0;
    let ids = 0;
    store.subscribe((c) => {
      events++;
      ids = c.ids.size;
    });
    store.execute(new SetManyCommand(entries, [[0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 0, 1]]));
    expect(events).toBe(1);
    expect(ids).toBe(3);
  });

  it('merges inside a gesture and keeps the original values for undo', () => {
    const store = setup();
    store.beginGesture('Drag');
    for (let i = 1; i <= 5; i++) store.execute(setMany(entries, [[i / 10, 0, 0, 1], [i / 10, 0, 0, 1], [i / 10, 0, 0, 1]]));
    store.endGesture();
    expect(store.history.entries).toHaveLength(1);
    expect(store.doc.strokes[2].color[0]).toBeCloseTo(0.5);
    store.undo();
    expect(store.doc.strokes[2].color).toEqual([0, 0, 1, 1]);
  });
});

describe('editMany session', () => {
  it('a drag over many strokes is one undo step; relative compute uses the originals', () => {
    const doc = docStore.doc;
    doc.strokes.push(mk('m1', [0.2, 0, 0, 1]), mk('m2', [0.6, 0, 0, 0.5]), mk('m3', [0.4, 0, 0, 1]));
    docStore.history.clear();
    const spec = { targets: ['m1', 'm2', 'm3'], path: 'color', label: 'Change Colour' };
    const hsvShift = (d: number) => (orig: unknown) => shiftHue(orig as number[], d);
    editMany(spec, hsvShift(30), 'start');
    editMany(spec, hsvShift(60), 'change');
    editMany(spec, hsvShift(120), 'change');
    editMany(spec, hsvShift(120), 'end');
    expect(docStore.history.entries).toHaveLength(1);
    expect(docStore.doc.strokes.find((s) => s.id === 'm2')!.color[3]).toBe(0.5);
    docStore.undo();
    expect(docStore.doc.strokes.find((s) => s.id === 'm2')!.color).toEqual([0.6, 0, 0, 0.5]);
    expect(docStore.doc.strokes.find((s) => s.id === 'm1')!.color).toEqual([0.2, 0, 0, 1]);
  });

  it('a single typed number is one undo step for all', () => {
    const spec = { targets: ['m1', 'm2', 'm3'], path: 'seed', label: 'Change Seed' };
    docStore.history.clear();
    editMany(spec, (o, i) => Number(o) + 10 + i, 'commit');
    expect(docStore.history.entries).toHaveLength(1);
    expect(docStore.doc.strokes.filter((s) => s.id.startsWith('m')).map((s) => s.seed)).toEqual([11, 12, 13]);
    docStore.undo();
    expect(docStore.doc.strokes.filter((s) => s.id.startsWith('m')).map((s) => s.seed)).toEqual([1, 1, 1]);
  });
});
