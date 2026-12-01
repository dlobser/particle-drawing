/** Single-file project: .pdraw.json, arrays inline (spec: "Small projects can save as a single .json"). */
import { parseDocument, serializeDocument } from '../core/serialize';
import { safeFilePart } from './naming';
import { registerIoFormat } from './registry';
import { assertValidDocument } from './schema';

registerIoFormat({
  id: 'pdraw-json',
  label: 'Particle Drawing project (.pdraw.json)',
  extensions: ['.pdraw.json', '.json'],
  order: 0,
  async importDocument(file) {
    const text = await file.text();
    assertValidDocument(JSON.parse(text));
    return parseDocument(text);
  },
  async exportDocument(doc) {
    return new Blob([serializeDocument(doc)], { type: 'application/json' });
  },
  fileName: (doc) => `${safeFilePart(String(doc.settings.name ?? 'drawing'))}.pdraw.json`,
});
