import { describe, expect, it } from 'vitest';
import { createDocument, DocStore, type Stroke } from '../../core';
import { addLookCommand, assignLookCommand, commonLook, deleteLookCommand, lookUsage, makeUniqueCommand, newDefaultLook, strokesOf } from './lookOps';

function setup() {
  const doc = createDocument();
  const [dust, plain] = doc.looks;
  const mk = (id: string, look: string): Stroke => ({ id, kind: 'ink', surface: 's', look, color: [0, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {} });
  doc.strokes.push(mk('a', dust.id), mk('b', dust.id), mk('c', plain.id));
  return { store: new DocStore(doc), dust, plain };
}

describe('Look ops', () => {
  it('assigns one Look to many strokes in one undo step', () => {
    const { store, dust, plain } = setup();
    expect(commonLook(strokesOf(store.doc, ['a', 'c']))).toBe('mixed');
    store.execute(assignLookCommand(store.doc, ['a', 'b', 'c'], plain.id)!);
    expect(lookUsage(store.doc, plain.id)).toBe(3);
    store.undo();
    expect(lookUsage(store.doc, dust.id)).toBe(2);
    expect(lookUsage(store.doc, plain.id)).toBe(1);
  });

  it('new Look assigned to the selection; make unique; delete reassigns to default', () => {
    const { store, dust } = setup();
    const look = newDefaultLook(store.doc);
    store.execute(addLookCommand(store.doc, look, 'New Look', ['a']));
    expect(store.doc.strokes.find((s) => s.id === 'a')!.look).toBe(look.id);
    // b shares Pencil Dust with nobody else now? no: only b uses it -> already unique
    expect(makeUniqueCommand(store.doc, ['b']).command).toBeNull();
    store.execute(assignLookCommand(store.doc, ['a'], dust.id)!);
    const u = makeUniqueCommand(store.doc, ['a']);
    store.execute(u.command!);
    expect(store.doc.looks.length).toBe(4);
    expect(store.doc.strokes.find((s) => s.id === 'a')!.look).toBe(u.looks[0]);
    expect(lookUsage(store.doc, dust.id)).toBe(1);
    store.execute(deleteLookCommand(store.doc, u.looks[0])!);
    expect(store.doc.strokes.find((s) => s.id === 'a')!.look).toBe(store.doc.settings.defaultLook);
    expect(deleteLookCommand(store.doc, store.doc.settings.defaultLook)).toBeNull();
    store.undo();
    expect(store.doc.strokes.find((s) => s.id === 'a')!.look).toBe(u.looks[0]);
  });
});
