import { describe, expect, it } from 'vitest';
import { planLook } from './project';
import { createStartDocument, defaultEditorBrush } from './startDocument';
import { ownerStarters } from './starters';

describe('start document', () => {
  it('is black, and already holds the owner brushes as Looks, the first being the default', () => {
    const doc = createStartDocument();
    expect(doc.settings.background).toEqual([0, 0, 0, 1]);
    const names = doc.looks.map((l) => l.name);
    expect(names[0]).toBe('Oil');
    expect(names).toContain('Chalk');
    expect(names).toContain('Airbrush');
    expect(doc.settings.defaultLook).toBe(doc.looks[0].id);
    // every curve a Look names exists in the document
    const ids = new Set(doc.curves.map((c) => c.id));
    for (const l of doc.looks) for (const st of l.styles) for (const v of Object.values(st)) if (typeof v === 'string' && v.startsWith('crv')) expect(ids.has(v)).toBe(true);
  });

  it('picking an owner brush afterwards reuses the Look already in the project', () => {
    const doc = createStartDocument();
    for (const p of ownerStarters()) expect(planLook(doc, p)?.kind).toBe('existing');
  });

  it('starts a first-time user with white ink and the first owner brush', () => {
    const b = defaultEditorBrush();
    expect(b.color).toEqual([1, 1, 1, 1]);
    expect(b.name).toBe('Oil');
  });
});
