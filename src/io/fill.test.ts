import { describe, expect, it } from 'vitest';
import { createDocument, parseDocument, serializeDocument, type Stroke } from '../core';
import { createFillStroke } from '../core/fill';
import { readPdraw, writePdraw } from './package/pdraw';
import { validateSchema } from './schema';

function docWithFill() {
  const doc = createDocument({ fps: 24, frames: 10 });
  const surface = doc.nodes.find((n) => n.type === 'surface')!.id;
  const pts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 0, 100, 0, 0, 100, 0, 0, 100, 100, 0, 100, 100, 0, 100, 100, 0];
  const outer: Stroke = { id: 'outer', kind: 'ink', surface, look: doc.looks[0].id, color: [1, 1, 1, 1], seed: 1, curve: { type: 'bezier', closed: true, count: 3, points: pts }, channels: {} };
  const look = { id: 'fillLook', name: 'Fill', styles: [{ type: 'fill', mode: 'particles', density: 3 }, { type: 'fill', mode: 'texture', texture: 'tex1', textureScale: 64 }] };
  const fill = createFillStroke({ id: 'fill1', boundaries: [outer], look: look.id, color: [1, 0, 0, 0.5], seed: 9, order: 'above' });
  doc.looks.push(look);
  doc.strokes.push(outer, fill);
  doc.layers[0].drawings[0].strokes.push('fill1', 'outer');
  return doc;
}

describe('fills in files', () => {
  it('pass the schema and survive .pdraw.json and .pdraw round trips', () => {
    const doc = docWithFill();
    const before = JSON.parse(JSON.stringify(doc));
    expect(validateSchema(before)).toEqual([]);
    // loading fills in registry defaults of the fill styles; after that every round trip is exact
    const once = JSON.parse(JSON.stringify(parseDocument(serializeDocument(doc))));
    expect(once.strokes).toEqual(before.strokes);
    expect(once.looks.find((l: { id: string }) => l.id === 'fillLook').styles[0]).toMatchObject({ type: 'fill', mode: 'particles', density: 3 });
    expect(JSON.parse(JSON.stringify(parseDocument(serializeDocument(once))))).toEqual(once);
    const back = readPdraw(writePdraw(once));
    expect(JSON.parse(JSON.stringify(back))).toEqual(once);
    const f = back.strokes.find((s) => s.id === 'fill1')!;
    expect(f.kind).toBe('fill');
    expect(f.fill).toEqual({ boundaries: ['outer'], order: 'above', rule: 'evenodd' });
    expect(f.curve.count).toBe(0);
  });
});

describe('fill schema', () => {
  it('rejects a malformed fill record', () => {
    const doc = JSON.parse(JSON.stringify(docWithFill()));
    doc.strokes[1].fill = { boundaries: 'outer', order: 'sideways' };
    expect(validateSchema(doc).length).toBeGreaterThan(0);
  });
});
