/**
 * JSON serialisation with versioning, migrations and unknown-field preservation.
 * Load: parse -> migrate step by step to FORMAT_VERSION -> normalise (fill missing required fields
 * only; never delete anything). Save: JSON.stringify of the document as is.
 */
import { applyDefaults } from './properties';
import { newId } from './ids';
import { FORMAT_NAME, FORMAT_VERSION, type PDDocument } from './types';
import { createDocument } from './defaults';

export interface Migration {
  from: string;
  to: string;
  run(raw: Record<string, unknown>): Record<string, unknown>;
}

/** Ordered list of migrations. Add one per format version bump. */
export const MIGRATIONS: Migration[] = [
  // Example for the next bump:
  // { from: '1.0', to: '1.1', run: (d) => ({ ...d, version: '1.1' }) },
];

export class DocumentFormatError extends Error {}

export function serializeDocument(doc: PDDocument, pretty = false): string {
  return JSON.stringify(doc, null, pretty ? 2 : undefined);
}

const majorOf = (v: string) => Number(String(v).split('.')[0]);

export function parseDocument(text: string): PDDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new DocumentFormatError(`Not valid JSON: ${(e as Error).message}`);
  }
  return loadDocument(raw);
}

export function loadDocument(raw: unknown): PDDocument {
  if (!raw || typeof raw !== 'object') throw new DocumentFormatError('Document is not an object');
  let d = raw as Record<string, unknown>;
  if (d.format !== FORMAT_NAME) throw new DocumentFormatError(`Unknown format "${String(d.format)}"`);
  let version = String(d.version ?? '1.0');
  for (let guard = 0; guard < 100 && version !== FORMAT_VERSION; guard++) {
    const m = MIGRATIONS.find((x) => x.from === version);
    if (!m) break;
    d = m.run(d);
    version = m.to;
    d.version = version;
  }
  if (majorOf(version) > majorOf(FORMAT_VERSION)) {
    throw new DocumentFormatError(`File version ${version} is newer than this build (${FORMAT_VERSION})`);
  }
  return normalizeDocument(d);
}

/** Fill required fields that are missing. Never removes or renames anything. */
export function normalizeDocument(d: Record<string, unknown>): PDDocument {
  const base = createDocument();
  const doc = d as unknown as PDDocument;
  doc.settings = { ...base.settings, ...(doc.settings ?? {}) };
  for (const c of ['nodes', 'layers', 'strokes', 'looks', 'curves', 'tracks', 'assets', 'fields', 'buffers'] as const) {
    if (!Array.isArray(doc[c])) (doc as unknown as Record<string, unknown[]>)[c] = [];
  }
  if (!doc.nodes.length) doc.nodes = base.nodes;
  if (!doc.looks.length) {
    doc.looks = base.looks;
    doc.curves.push(...base.curves);
  }
  if (!doc.looks.some((l) => l.id === doc.settings.defaultLook)) doc.settings.defaultLook = doc.looks[0].id;
  if (!doc.layers.length) doc.layers = base.layers;
  for (const layer of doc.layers) {
    layer.visible ??= true;
    layer.drawings ??= [];
    for (const dr of layer.drawings) {
      dr.id ??= newId('d');
      dr.strokes ??= [];
    }
  }
  for (const s of doc.strokes) {
    s.channels ??= {};
    s.color ??= [0, 0, 0, 1];
    s.seed ??= 1;
  }
  for (const look of doc.looks) {
    look.styles ??= [];
    for (const st of look.styles) applyDefaults(`style:${st.type}`, st);
  }
  for (const t of doc.tracks) t.keys ??= [];
  if (!Array.isArray(doc.drivers)) doc.drivers = [];
  for (const e of doc.drivers) e.stack ??= [];
  return doc;
}
