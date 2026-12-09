import { describe, expect, it } from 'vitest';
import { createDocument, DocStore, type LookStyle, type Stroke } from '../../core';
import { createSoundStyle } from '../../core/sound/model';
import {
  addLookCommand, addStyleCommand, assignLookCommand, commonLook, deleteLookCommand, lookUsage, makeUniqueCommand, moveStyleCommand, newDefaultLook,
  removeStyleCommand, strokesOf,
} from './lookOps';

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

  it('adds, reorders and removes a sound style, each one undo step', () => {
    const { store, dust } = setup();
    const n = dust.styles.length;
    const sound = createSoundStyle() as unknown as LookStyle;
    store.execute(addStyleCommand(dust.id, sound, 'Add sound style'));
    const look = () => store.doc.looks.find((l) => l.id === dust.id)!;
    expect(look().styles.length).toBe(n + 1);
    expect(look().styles[n]).toMatchObject({ type: 'sound', source: 'synth', enabled: true });

    expect(moveStyleCommand(store.doc, dust.id, 0, -1)).toBeNull();
    expect(moveStyleCommand(store.doc, dust.id, n, 1)).toBeNull();
    store.execute(moveStyleCommand(store.doc, dust.id, n, -1)!);
    expect(look().styles[n - 1].type).toBe('sound');
    store.undo();
    expect(look().styles[n].type).toBe('sound');

    store.execute(removeStyleCommand(store.doc, dust.id, n)!);
    expect(look().styles.some((s) => s.type === 'sound')).toBe(false);
    expect(removeStyleCommand(store.doc, dust.id, 99)).toBeNull();
    store.undo();
    expect(look().styles[n]).toBe(sound);
    store.undo();
    expect(look().styles.length).toBe(n);
  });
});
