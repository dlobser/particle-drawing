import { describe, expect, it } from 'vitest';
import { createDocument, serializeDocument } from '../core';
import { createDriver } from '../core/drivers';
import { validateSchema } from './schema';

describe('schema: drivers and audio clips', () => {
  it('accepts drivers and clip tracks, rejects bad driver types', () => {
    const doc = createDocument();
    doc.drivers = [{ id: 'e', target: 'x', path: 'strength', stack: [createDriver('wave'), createDriver('expression', { expr: 'value * 2' })] }];
    doc.settings.audio = [
      { id: 'au', name: 'drums', volume: 1, clips: [{ id: 'c', asset: 'snd', start: 0, in: 0, length: 2, gain: 1, fadeIn: 0.1 }] },
      { id: 'old', name: 'legacy', volume: 1, asset: 'snd', offset: 12 },
    ];
    expect(validateSchema(JSON.parse(serializeDocument(doc)))).toEqual([]);
    (doc.drivers[0].stack[0] as { type: string }).type = 'magic';
    expect(validateSchema(JSON.parse(serializeDocument(doc))).length).toBeGreaterThan(0);
  });
});
