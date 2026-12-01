/** The .pdraw package (zip, stored) - the full project format. See package/pdraw.ts. */
import { readPdraw, writePdraw } from './package/pdraw';
import { safeFilePart } from './naming';
import { registerIoFormat } from './registry';

registerIoFormat({
  id: 'pdraw',
  label: 'Particle Drawing package (.pdraw)',
  extensions: ['.pdraw'],
  order: 1,
  async importDocument(file) {
    return readPdraw(new Uint8Array(await file.arrayBuffer()));
  },
  async exportDocument(doc) {
    return new Blob([writePdraw(doc) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
  },
  fileName: (doc) => `${safeFilePart(String(doc.settings.name ?? 'drawing'))}.pdraw`,
});
