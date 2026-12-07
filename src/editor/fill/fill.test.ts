import { beforeEach, describe, expect, it } from 'vitest';
import { createDocument, type Stroke } from '../../core';
import { isFill, type FillStroke } from '../../core/fill';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { enclosedHoles, innermostContaining, type Outline } from './bucket';
import { addSelectionToFill, fillSelection, removeFills, removeSelectionFromFill, useFillPrefs, withOrphanedFills } from './ops';

const rectPts = (x: number, y: number, w: number, h: number) => {
  const p: number[] = [];
  for (const [a, b] of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]) p.push(a, b, 0, a, b, 0, a, b, 0);
  return p;
};

function setup() {
  const doc = createDocument({ fps: 24, frames: 10 });
  const surface = doc.nodes.find((n) => n.type === 'surface')!.id;
  const mk = (id: string, pts: number[]): Stroke => ({ id, kind: 'ink', surface, look: doc.looks[0].id, color: [1, 1, 1, 1], seed: 1, curve: { type: 'bezier', closed: true, count: 4, points: pts }, channels: {} });
  doc.strokes.push(mk('a', rectPts(0, 0, 100, 100)), mk('b', rectPts(25, 25, 50, 50)), mk('c', rectPts(40, 40, 10, 10)));
  doc.layers[0].drawings[0].strokes.push('a', 'b', 'c');
  docStore.replaceDocument(doc);
  useFillPrefs.setState({ look: '', bucketHoles: true, order: 'below', fillNewStrokes: false });
  useEditor.setState({ frame: 0, selection: [] });
}
const fills = () => docStore.doc.strokes.filter(isFill) as FillStroke[];
const drawing = () => docStore.doc.layers[0].drawings[0].strokes;
const select = (...ids: string[]) => useEditor.getState().setSelection(ids);

beforeEach(setup);

describe('fill commands', () => {
  it('Fill selection makes one fill under its first outline, with a fill Look, in one undo step', () => {
    select('b', 'a');
    const id = fillSelection()!;
    expect(fills()).toHaveLength(1);
    expect(fills()[0].fill.boundaries).toEqual(['a', 'b']);
    expect(drawing()).toEqual([id, 'a', 'b', 'c']);
    const look = docStore.doc.looks.find((l) => l.id === fills()[0].look)!;
    expect(look.styles.some((s) => s.type === 'fill')).toBe(true);
    expect(useEditor.getState().selection).toEqual([id]);
    const looks = docStore.doc.looks.length;
    docStore.undo();
    expect(fills()).toHaveLength(0);
    expect(drawing()).toEqual(['a', 'b', 'c']);
    expect(docStore.doc.looks.length).toBe(looks - 1);
    docStore.redo();
    expect(fills()).toHaveLength(1);
    expect(drawing()).toEqual([id, 'a', 'b', 'c']);
    // a second fill reuses the fill Look
    select('c');
    fillSelection();
    expect(new Set(fills().map((f) => f.look)).size).toBe(1);
  });

  it('adds holes, removes outlines and fills, undoably', () => {
    select('a');
    const id = fillSelection()!;
    select(id, 'b', 'c');
    expect(addSelectionToFill()).toBe(true);
    expect(fills()[0].fill.boundaries).toEqual(['a', 'b', 'c']);
    // selecting an outline is enough to target its fill
    select('b');
    expect(removeSelectionFromFill()).toBe(1);
    expect(fills()[0].fill.boundaries).toEqual(['a', 'c']);
    docStore.undo();
    expect(fills()[0].fill.boundaries).toEqual(['a', 'b', 'c']);
    select('a');
    expect(removeFills()).toBe(1);
    expect(fills()).toHaveLength(0);
    expect(docStore.doc.strokes.some((s) => s.id === 'a')).toBe(true);
    docStore.undo();
    expect(fills()).toHaveLength(1);
  });

  it('deleting every outline of a fill deletes the fill too; deleting one outline keeps it', () => {
    select('a', 'b');
    const id = fillSelection()!;
    expect(withOrphanedFills(docStore.doc, ['b'])).toEqual(['b']);
    expect(withOrphanedFills(docStore.doc, ['a', 'b'])).toEqual(['a', 'b', id]);
  });

  it('copies of a fill are drawn by the copies of its outlines', async () => {
    const { duplicateStrokes } = await import('../edit/clipboard');
    select('a');
    const id = fillSelection()!;
    select(id, 'a');
    const ids = duplicateStrokes();
    const copy = docStore.doc.strokes.find((s) => ids.includes(s.id) && isFill(s)) as FillStroke;
    const outline = ids.find((x) => x !== copy.id)!;
    expect(copy.fill.boundaries).toEqual([outline]);
  });
});

describe('fill new brush strokes', () => {
  it('a committed brush stroke gets its own fill when the option is on', async () => {
    await import('./brushFill');
    const { brushHooks } = await import('../drawing/brushHooks');
    const run = (s: Stroke) => brushHooks.forEach((h) => h.finish?.(s, []));
    const a = docStore.doc.strokes.find((s) => s.id === 'a')!;
    run(a);
    await Promise.resolve();
    expect(fills()).toHaveLength(0);
    useFillPrefs.setState({ fillNewStrokes: true });
    run(a);
    await Promise.resolve();
    expect(fills().map((f) => f.fill.boundaries)).toEqual([['a']]);
  });
});

describe('bucket containment', () => {
  const sq = (id: string, x: number, y: number, s: number): Outline => ({ id, pts: [x, y, 0, x + s, y, 0, x + s, y + s, 0, x, y + s, 0] });
  const outlines = [sq('big', 0, 0, 100), sq('mid', 20, 20, 60), sq('small', 40, 40, 10), sq('other', 200, 0, 50)];
  it('finds the innermost outline around the point', () => {
    expect(innermostContaining(outlines, 10, 10)?.id).toBe('big');
    expect(innermostContaining(outlines, 30, 30)?.id).toBe('mid');
    expect(innermostContaining(outlines, 45, 45)?.id).toBe('small');
    expect(innermostContaining(outlines, 150, 10)).toBeNull();
  });
  it('enclosed outlines become holes (outermost only)', () => {
    const big = outlines[0];
    expect(enclosedHoles(outlines, big, 10, 10).map((o) => o.id)).toEqual(['mid']);
    expect(enclosedHoles(outlines, outlines[1], 30, 30).map((o) => o.id)).toEqual(['small']);
  });
  it('an open outline counts as closed by a straight line', () => {
    const u: Outline = { id: 'u', pts: [0, 100, 0, 0, 0, 0, 100, 0, 0, 100, 100, 0] };
    expect(innermostContaining([u], 50, 50)?.id).toBe('u');
  });
});
