/**
 * Standalone preset files (spec "format": brushes, Looks, fields and rigs export as small preset files
 * in the same notation). A preset carries the object plus the shared curves and assets it refers to:
 *
 *   { "format": "particle-drawing-preset", "version": "1.0", "kind": "look", "name": "Chalk",
 *     "data": { ...the Look... }, "curves": [ ...curve assets... ], "assets": [ ...assets... ] }
 *
 * Extension: .pdpreset.json. Importing re-ids everything so presets can be loaded many times.
 */
import { newId } from '../core/ids';
import type { Asset, CurveAsset, PDDocument } from '../core/types';

export const PRESET_FORMAT = 'particle-drawing-preset';
export const PRESET_EXTENSION = '.pdpreset.json';
export type PresetKind = 'brush' | 'look' | 'field' | 'rig';

export interface Preset {
  format: typeof PRESET_FORMAT;
  version: string;
  kind: PresetKind;
  name: string;
  data: Record<string, unknown>;
  curves: CurveAsset[];
  assets: Asset[];
  [extra: string]: unknown;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Every string anywhere in a value (for finding referenced ids). */
function strings(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') out.add(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
}

export function makePreset(kind: PresetKind, data: unknown, doc?: PDDocument): Preset {
  const d = clone(data) as Record<string, unknown>;
  const refs = strings(d);
  const curves = doc ? doc.curves.filter((c) => refs.has(c.id)).map(clone) : [];
  const assets = doc ? doc.assets.filter((a) => refs.has(a.id)).map(clone) : [];
  return { format: PRESET_FORMAT, version: '1.0', kind, name: String(d.name ?? kind), data: d, curves, assets };
}

export const presetToJson = (kind: PresetKind, data: unknown, doc?: PDDocument): string => JSON.stringify(makePreset(kind, data, doc), null, 1);

export function parsePreset(text: string): Preset {
  const p = JSON.parse(text) as Preset;
  if (!p || p.format !== PRESET_FORMAT) throw new Error('Not a Particle Drawing preset file');
  if (!['brush', 'look', 'field', 'rig'].includes(p.kind)) throw new Error(`Unknown preset kind "${String(p.kind)}"`);
  if (!p.data || typeof p.data !== 'object') throw new Error('Preset has no data');
  p.curves = Array.isArray(p.curves) ? p.curves : [];
  p.assets = Array.isArray(p.assets) ? p.assets : [];
  return p;
}

/**
 * Prepare a preset for adding to a document: new ids for the object (if it has one), its curves and
 * assets, with references rewritten. Returns plain objects; the caller adds them with commands.
 */
export function instantiatePreset(p: Preset): { data: Record<string, unknown>; curves: CurveAsset[]; assets: Asset[] } {
  const map = new Map<string, string>();
  const curves = p.curves.map((c) => {
    const n = clone(c);
    n.id = newId('crv');
    map.set(c.id, n.id);
    return n;
  });
  const assets = p.assets.map((a) => {
    const n = clone(a);
    n.id = newId('a');
    map.set(a.id, n.id);
    return n;
  });
  const remap = (v: unknown): unknown => {
    if (typeof v === 'string') return map.get(v) ?? v;
    if (Array.isArray(v)) return v.map(remap);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x)]));
    return v;
  };
  const data = remap(clone(p.data)) as Record<string, unknown>;
  if (typeof data.id === 'string') data.id = newId(p.kind === 'look' ? 'lk' : p.kind === 'field' ? 'fld' : 'n');
  return { data, curves, assets };
}
