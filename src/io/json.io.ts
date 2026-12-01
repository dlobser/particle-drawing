/** Single-file project: .pdraw.json, arrays inline (spec: "Small projects can save as a single .json"). */
import { parseDocument, serializeDocument } from '../core/serialize';
import { registerIoFormat } from './registry';

registerIoFormat({
  id: 'pdraw-json',
  label: 'Particle Drawing project (.pdraw.json)',
  extensions: ['.pdraw.json', '.json'],
  order: 0,
  async importDocument(file) {
    return parseDocument(await file.text());
  },
  async exportDocument(doc) {
    return new Blob([serializeDocument(doc)], { type: 'application/json' });
  },
  fileName: () => 'drawing.pdraw.json',
});
