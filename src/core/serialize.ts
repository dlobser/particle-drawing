/**
 * JSON serialisation with versioning, migrations and unknown-field preservation.
 * Load: parse -> migrate step by step to FORMAT_VERSION -> normalise (fill missing required fields
 * only; never delete anything). Save: JSON.stringify of the document as is.
 */
import { applyDefaults } from './properties';
import { newId } from './ids';
import { FORMAT_NAME, FORMAT_VERSION, type Layer, type PDDocument } from './types';
import { createDocument } from './defaults';

export interface Migration {
  from: string;
  to: string;
  run(raw: Record<string, unknown>): Record<string, unknown>;
}

/** Ordered list of migrations. Add one per format version bump. */
export const MIGRATIONS: Migration[] = [
  // 1.1 comps (core/comps): a 1.0 file is one comp, open and main; its content stays at the top level.
  {
    from: '1.0',
    to: '1.1',
    run: (d) => {
      if (Array.isArray(d.comps) && typeof d.openComp === 'string') return { ...d, version: '1.1' };
      const id = newId('cmp');
      return { ...d, version: '1.1', comps: [{ id, name: 'Main' }], openComp: id, mainComp: id };
    },
  },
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
  normalizeLayers(doc.layers);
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
  normalizeComps(doc);
  return doc;
}

function normalizeLayers(layers: Layer[]): void {
  for (const layer of layers) {
    layer.visible ??= true;
    if (!Array.isArray(layer.drawings)) layer.drawings = [];
    for (const dr of layer.drawings) {
      dr.id ??= newId('d');
      dr.strokes ??= [];
    }
    // comp layers (core/comps): clips, never drawings (readers that only know drawings see an empty layer)
    if (layer.kind === 'comp' && !Array.isArray(layer.clips)) layer.clips = [];
  }
}

/** Comps header (open + main comp ids valid) and the stored comps' required arrays. */
function normalizeComps(doc: PDDocument): void {
  if (!Array.isArray(doc.comps)) doc.comps = [];
  doc.comps = doc.comps.filter((c) => c && typeof c === 'object' && typeof c.id === 'string');
  for (const c of doc.comps) {
    c.name ??= 'Comp';
    if (c.id === doc.openComp) continue;
    for (const k of ['nodes', 'layers', 'strokes', 'tracks', 'drivers', 'fields'] as const) if (!Array.isArray(c[k])) (c as Record<string, unknown>)[k] = [];
    normalizeLayers(c.layers!);
    c.settings = { frames: doc.settings.frames, width: doc.settings.width, height: doc.settings.height, background: doc.settings.background, ...(c.settings ?? {}) };
  }
  if (!doc.openComp || !doc.comps.some((c) => c.id === doc.openComp)) {
    const id = typeof doc.openComp === 'string' && doc.openComp ? doc.openComp : newId('cmp');
    doc.comps.unshift({ id, name: 'Main' });
    doc.openComp = id;
  }
  if (!doc.mainComp || !doc.comps.some((c) => c.id === doc.mainComp)) doc.mainComp = doc.comps[0].id;
}
