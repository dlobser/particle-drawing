/**
 * Brush library presets (`.pdbrush`): one self-contained file per brush. It is the existing standalone preset
 * format (`io/presets.ts`, format "particle-drawing-preset", kind "brush") at version 2.0, extended with the Look
 * it draws with and library fields:
 *
 *   { "format": "particle-drawing-preset", "version": "2.0", "kind": "brush",
 *     "id": "bp_...", "name": "Soft charcoal",
 *     "data":  { ...Brush: width, opacity, capture, dynamics grid with response curves... },
 *     "pen":   { "stabiliser", "stringLength", "pressureSmoothing" },
 *     "wet":   { "wet", "push" },
 *     "look":  { ...a full Look, its curve / asset ids point into "curves" / "assets" } | null,
 *     "curves": [...], "assets": [ { id, name, mime, dataUrl } ],          (images embedded as data URLs)
 *     "include": { "color": false, "symmetry": false, "forces": false },
 *     "color"?: [r,g,b,a], "symmetry"?: { "stack": [...] }, "forces"?: [ ...brush-bound force nodes... ],
 *     "tags": [], "folder": "", "favourite": false,
 *     "created": "ISO", "modified": "ISO",
 *     "thumbnail"?: { "key": "<content hash>", "dataUrl": "data:image/png;base64,..." } }
 *
 * Old v1 brush / Look preset files still parse (`presetFromAny`). Unknown fields anywhere are kept.
 * Pure: no DOM, no IndexedDB (tests run in node).
 */
import { newId } from '../../core/ids';
import type { Asset, CurveAsset, Look, RGBA } from '../../core/types';
import { PRESET_FORMAT, parsePreset, type Preset } from '../presets';

export const BRUSH_EXTENSION = '.pdbrush';
export const BRUSH_PRESET_VERSION = '2.0';

export interface PenPrefs {
  stabiliser: 'off' | 'light' | 'heavy' | 'pullString';
  stringLength: number;
  pressureSmoothing: number;
}
export interface WetPrefs {
  wet: number;
  push: number;
}
export interface IncludeOptions {
  color: boolean;
  symmetry: boolean;
  forces: boolean;
}

export interface BrushPreset {
  format: typeof PRESET_FORMAT;
  version: string;
  kind: 'brush';
  id: string;
  name: string;
  /** Brush settings (core Brush without id/name; `color` only when include.color). */
  data: Record<string, unknown>;
  pen?: PenPrefs;
  wet?: WetPrefs;
  look: Look | null;
  curves: CurveAsset[];
  assets: Asset[];
  include: IncludeOptions;
  color?: RGBA;
  symmetry?: { stack: unknown[] };
  forces?: Record<string, unknown>[];
  tags: string[];
  folder: string;
  favourite: boolean;
  created: string;
  modified: string;
  thumbnail?: { key: string; dataUrl: string };
  /** Built-in presets are read-only (never stored). */
  builtIn?: boolean;
  [extra: string]: unknown;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// ---------------------------------------------------------------------------------------------
// hashing

/** cyrb53: 53-bit string hash, as 14 hex digits. */
export function hashText(s: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return n.toString(16).padStart(14, '0');
}

/** JSON with object keys sorted (stable across key order). */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Fields of a Look that do not change how it renders (ignored by the content hash). */
const LOOK_META = new Set(['id', 'name', 'libraryPreset']);

/**
 * Content hash of a Look: its styles with every curve reference replaced by the curve's content and every
 * asset reference by a hash of the asset's data, so two copies with different ids hash the same.
 */
export function lookContentHash(look: Look, curves: readonly CurveAsset[], assets: readonly Asset[]): string {
  const cmap = new Map(curves.map((c) => [c.id, c]));
  const amap = new Map(assets.map((a) => [a.id, a]));
  const sub = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const c = cmap.get(v);
      if (c) {
        const { id: _i, name: _n, ...rest } = c;
        return `curve:${canonicalJson(rest)}`;
      }
      const a = amap.get(v);
      if (a) return `asset:${hashText(String(a.dataUrl ?? a.file ?? a.id))}`;
      return v;
    }
    if (Array.isArray(v)) return v.map(sub);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sub(x)]));
    return v;
  };
  const body = Object.fromEntries(Object.entries(look).filter(([k]) => !LOOK_META.has(k)));
  return hashText(canonicalJson(sub(body)));
}

/** Hash of everything that changes the mark (brush settings + Look content + included extras). */
export function presetContentHash(p: BrushPreset): string {
  const look = p.look ? lookContentHash(p.look, p.curves, p.assets) : 'none';
  return hashText(canonicalJson({ data: p.data, pen: p.pen, wet: p.wet, look, color: p.include.color ? p.color : null }));
}

// ---------------------------------------------------------------------------------------------
// build / parse

/** Every string anywhere in a value (to find referenced curve / asset ids). */
function strings(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') out.add(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
}

/** Curves and assets of a source that a value refers to (by id), cloned. */
export function referenced(v: unknown, curves: readonly CurveAsset[], assets: readonly Asset[]): { curves: CurveAsset[]; assets: Asset[] } {
  const refs = strings(v);
  return { curves: curves.filter((c) => refs.has(c.id)).map(clone), assets: assets.filter((a) => refs.has(a.id)).map(clone) };
}

export interface PresetInput {
  id?: string;
  name: string;
  brush: Record<string, unknown>;
  pen?: PenPrefs;
  wet?: WetPrefs;
  look: Look | null;
  /** Where the Look's curve / asset ids resolve (a project or another preset). */
  curves: readonly CurveAsset[];
  assets: readonly Asset[];
  include?: Partial<IncludeOptions>;
  symmetry?: unknown[];
  forces?: Record<string, unknown>[];
  tags?: string[];
  folder?: string;
  now?: Date;
}

/** Build a self-contained preset. The brush's colour is kept only with include.color. */
export function buildPreset(inp: PresetInput): BrushPreset {
  const include: IncludeOptions = { color: false, symmetry: false, forces: false, ...inp.include };
  const { id: _id, name: _name, color, ...data } = clone(inp.brush);
  const look = inp.look ? clone(inp.look) : null;
  if (look) delete look.libraryPreset;
  const forces = include.forces && inp.forces?.length ? clone(inp.forces) : undefined;
  const refs = referenced({ look, forces }, inp.curves, inp.assets);
  const t = (inp.now ?? new Date()).toISOString();
  const p: BrushPreset = {
    format: PRESET_FORMAT, version: BRUSH_PRESET_VERSION, kind: 'brush',
    id: inp.id ?? newId('bp'), name: inp.name, data,
    look, curves: refs.curves, assets: refs.assets.map(embedAsset), include,
    tags: inp.tags ?? [], folder: inp.folder ?? '', favourite: false, created: t, modified: t,
  };
  if (inp.pen) p.pen = { ...inp.pen };
  if (inp.wet) p.wet = { ...inp.wet };
  if (include.color && Array.isArray(color)) p.color = [...color] as RGBA;
  if (include.symmetry && inp.symmetry?.length) p.symmetry = { stack: clone(inp.symmetry) };
  if (forces) p.forces = forces;
  return p;
}

/** Assets travel with their data (a package's `file` path means nothing outside it). */
function embedAsset(a: Asset): Asset {
  const n = clone(a);
  if (n.dataUrl) delete n.file;
  return n;
}

export function serialisePreset(p: BrushPreset): string {
  const { builtIn: _b, ...rest } = p;
  return JSON.stringify(rest, null, 1);
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Fill defaults on a parsed v2 preset; keeps every unknown field. */
export function normalisePreset(raw: Record<string, unknown>): BrushPreset {
  const p = raw as BrushPreset;
  if (p.format !== PRESET_FORMAT || p.kind !== 'brush') throw new Error('Not a brush preset');
  if (typeof p.id !== 'string' || !p.id) p.id = newId('bp');
  p.name = typeof p.name === 'string' && p.name ? p.name : 'Brush';
  p.data = isObj(p.data) ? p.data : {};
  p.look = isObj(p.look) && Array.isArray((p.look as Look).styles) ? p.look : null;
  p.curves = Array.isArray(p.curves) ? p.curves : [];
  p.assets = Array.isArray(p.assets) ? p.assets : [];
  p.include = { color: false, symmetry: false, forces: false, ...(isObj(p.include) ? p.include : {}) };
  p.tags = Array.isArray(p.tags) ? p.tags.filter((t): t is string => typeof t === 'string') : [];
  p.folder = typeof p.folder === 'string' ? p.folder : '';
  p.favourite = p.favourite === true;
  const now = new Date().toISOString();
  p.created = typeof p.created === 'string' ? p.created : now;
  p.modified = typeof p.modified === 'string' ? p.modified : p.created;
  delete p.builtIn;
  return p;
}

/**
 * Parse any preset text into a library brush preset: a v2 `.pdbrush`, an old v1 brush preset (no Look: the
 * Look in use stays) or a v1 Look preset (drawn with `fallbackBrush`).
 */
export function presetFromAny(text: string, fallbackBrush: Record<string, unknown> = {}, fileName = ''): BrushPreset {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (raw && raw.format === PRESET_FORMAT && raw.kind === 'brush' && (raw.version === BRUSH_PRESET_VERSION || 'look' in raw || 'include' in raw)) return normalisePreset(raw);
  const old: Preset = parsePreset(text);
  const base = fileName.replace(/(\.pdpreset\.json|\.pdbrush|\.json)$/i, '');
  if (old.kind === 'brush') {
    const { id: _i, name, color: _c, ...data } = old.data;
    return normalisePreset({
      format: PRESET_FORMAT, version: BRUSH_PRESET_VERSION, kind: 'brush', name: String(old.name ?? name ?? base ?? 'Brush'),
      data, look: null, curves: old.curves, assets: old.assets, legacy: 'v1-brush',
    });
  }
  if (old.kind === 'look') {
    const { id: _i, name: _n, color: _c, ...data } = clone(fallbackBrush);
    return normalisePreset({
      format: PRESET_FORMAT, version: BRUSH_PRESET_VERSION, kind: 'brush', name: String(old.name || base || 'Look'),
      data, look: old.data, curves: old.curves, assets: old.assets, legacy: 'v1-look',
    });
  }
  throw new Error(`A ${old.kind} preset is not a brush`);
}

/** File name for a preset: safe name + short id, so two brushes with one name do not overwrite each other. */
export function presetFileName(p: Pick<BrushPreset, 'id' | 'name'>): string {
  const base = p.name.replace(/[^A-Za-z0-9 _.,()+=@#&'-]+/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 60) || 'brush';
  return `${base} -- ${p.id.replace(/[^A-Za-z0-9_-]/g, '').slice(-10)}${BRUSH_EXTENSION}`;
}

// ---------------------------------------------------------------------------------------------
// import planning (id collisions)

export type CollisionPolicy = 'replace' | 'keepBoth' | 'skip';

export interface ImportPlan {
  /** Presets to store, already re-id'd where needed. */
  put: BrushPreset[];
  /** Ids that will be overwritten. */
  replaced: string[];
  skipped: string[];
}

/** Ids of incoming presets that already exist. */
export const collisions = (existing: Iterable<string>, incoming: readonly BrushPreset[]): string[] => {
  const have = new Set(existing);
  return incoming.filter((p) => have.has(p.id)).map((p) => p.id);
};

/**
 * How to bring presets into a library. Collisions follow the policy; "keepBoth" gives the incoming copy a new
 * id and a "(2)" style name. Duplicate ids inside the incoming batch keep the last one.
 */
export function planImport(existing: readonly Pick<BrushPreset, 'id' | 'name'>[], incoming: readonly BrushPreset[], policy: CollisionPolicy): ImportPlan {
  const byId = new Map<string, BrushPreset>();
  for (const p of incoming) byId.set(p.id, p);
  const have = new Set(existing.map((p) => p.id));
  const names = new Set(existing.map((p) => p.name));
  const out: ImportPlan = { put: [], replaced: [], skipped: [] };
  for (const p of byId.values()) {
    if (!have.has(p.id)) {
      out.put.push(p);
      names.add(p.name);
      continue;
    }
    if (policy === 'skip') out.skipped.push(p.id);
    else if (policy === 'replace') {
      out.put.push(p);
      out.replaced.push(p.id);
    } else {
      const copy = clone(p);
      copy.id = newId('bp');
      let i = 2;
      while (names.has(`${p.name} (${i})`)) i++;
      copy.name = `${p.name} (${i})`;
      names.add(copy.name);
      out.put.push(copy);
    }
  }
  return out;
}

/** A copy with a new id (Duplicate, and "Duplicate" of a built-in). */
export function duplicatePreset(p: BrushPreset, name: string, now = new Date()): BrushPreset {
  const c = clone(p);
  c.id = newId('bp');
  c.name = name;
  c.created = c.modified = now.toISOString();
  c.favourite = false;
  delete c.builtIn;
  return c;
}
