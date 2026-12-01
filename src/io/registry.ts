/**
 * Importers/exporters. Each src/io/*.io.ts registers one format. The File menu lists them
 * automatically (Open accepts every importer's extensions; Export lists every exporter).
 * Must not import from src/editor.
 */
import { createRegistry } from '../core/registry';
import type { PDDocument } from '../core/types';

export interface IoFormat {
  id: string;
  label: string;
  /** Lower-case, with dot, e.g. ".pdraw.json". */
  extensions: string[];
  order?: number;
  /** Read a file into a new document (File > Open). */
  importDocument?(file: Blob, name: string): Promise<PDDocument>;
  /** Write the document (File > Save / Export). */
  exportDocument?(doc: PDDocument): Promise<Blob>;
  /** Suggested file name for an export. */
  fileName?(doc: PDDocument): string;
}

export const ioFormats = createRegistry<IoFormat>('io format');

export function registerIoFormat(f: IoFormat): IoFormat {
  return ioFormats.register(f);
}

/** The format whose extension matches a file name (longest extension wins). */
export function formatForFile(name: string): IoFormat | undefined {
  const lower = name.toLowerCase();
  let best: IoFormat | undefined;
  let bestLen = 0;
  for (const f of ioFormats.all()) {
    for (const ext of f.extensions) {
      if (lower.endsWith(ext) && ext.length > bestLen && f.importDocument) {
        best = f;
        bestLen = ext.length;
      }
    }
  }
  return best;
}
