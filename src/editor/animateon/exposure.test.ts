import { describe, expect, it } from 'vitest';
import { createDocument, type PDDocument } from '../../core';
import { extendExposure, moveToPersistentLayer, shortDrawings } from './exposure';

function docWith(): PDDocument {
  const doc = createDocument({ exposure: 1 });
  doc.settings.frames = 48;
  const layer = doc.layers[0];
  layer.drawings = [
    { id: 'd1', start: 0, length: 1, strokes: ['a', 'b'] },
    { id: 'd2', start: 5, length: 2, strokes: ['c'] },
  ];
  return doc;
}

describe('Animate On exposure', () => {
  it('finds drawings that end before the last animated frame', () => {
    const doc = docWith();
    const s = shortDrawings(doc, ['a'], 12.4);
    expect(s).toHaveLength(1);
    expect(s[0].drawing.id).toBe('d1');
    expect(s[0].needEnd).toBe(13);
    expect(s[0].pushesLater).toBe(true);
    expect(shortDrawings(doc, ['a'], 0)).toHaveLength(0);
  });

  it('extends the hold through the last frame, later drawings ripple', () => {
    const doc = docWith();
    extendExposure(doc, ['a'], 12);
    const [d1, d2] = doc.layers[0].drawings;
    expect(d1.length).toBe(13);
    expect(d2.start).toBe(17);
  });

  it('moves the strokes to a persistent layer and drops the emptied drawing', () => {
    const doc = docWith();
    const id = moveToPersistentLayer(doc, ['a', 'b'], 30);
    const p = doc.layers.find((l) => l.id === id)!;
    expect(p.persistent).toBe(true);
    expect(doc.layers.indexOf(p)).toBe(1);
    expect(p.drawings[0]).toMatchObject({ start: 0, length: 48, strokes: ['a', 'b'] });
    expect(doc.layers[0].drawings.map((d) => d.id)).toEqual(['d2']);
    expect(shortDrawings(doc, ['a', 'b'], 30)).toHaveLength(0);
  });
});
