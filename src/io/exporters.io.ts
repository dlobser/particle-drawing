/**
 * Registered exporters: SVG (frame 0 through the render camera), baked polylines (JSON, CSV),
 * USD (.usda BasisCurves). glTF ribbons are not implemented yet (see docs/ARCHITECTURE.md "Output").
 * Exports that need options (frame, all frames) are in the Render workspace's Export section.
 */
import { safeFilePart } from './naming';
import { bakedPolylines, exportFrames, polylinesToCsv, polylinesToJson } from './polyline';
import { registerIoFormat } from './registry';
import { documentToSvg } from './svg';
import { documentToUsda } from './usd';
import type { PDDocument } from '../core/types';

const base = (doc: PDDocument) => safeFilePart(String(doc.settings.name ?? 'drawing'));

registerIoFormat({
  id: 'svg',
  label: 'SVG (frame 0, outlined strokes)',
  extensions: ['.svg'],
  order: 20,
  async exportDocument(doc) {
    return new Blob([documentToSvg(doc, { frame: 0 })], { type: 'image/svg+xml' });
  },
  fileName: (doc) => `${base(doc)}.svg`,
});

registerIoFormat({
  id: 'polylines-json',
  label: 'Baked polylines JSON (all frames)',
  extensions: ['.polylines.json'],
  order: 30,
  async exportDocument(doc) {
    return new Blob([polylinesToJson(doc, bakedPolylines(doc, exportFrames(doc, true)))], { type: 'application/json' });
  },
  fileName: (doc) => `${base(doc)}.polylines.json`,
});

registerIoFormat({
  id: 'polylines-csv',
  label: 'Baked polylines CSV (all frames)',
  extensions: ['.csv'],
  order: 31,
  async exportDocument(doc) {
    return new Blob([polylinesToCsv(bakedPolylines(doc, exportFrames(doc, true)))], { type: 'text/csv' });
  },
  fileName: (doc) => `${base(doc)}.polylines.csv`,
});

registerIoFormat({
  id: 'usda',
  label: 'USD BasisCurves (.usda)',
  extensions: ['.usda'],
  order: 40,
  async exportDocument(doc) {
    return new Blob([documentToUsda(doc)], { type: 'text/plain' });
  },
  fileName: (doc) => `${base(doc)}.usda`,
});
