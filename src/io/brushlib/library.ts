/**
 * Brush library storage, layered (see DECISIONS "Brush library"):
 *
 *   KV store (IndexedDB in the browser, `idb.ts`; MemoryKV in tests)   primary copy, per browser origin
 *   + optional mirror: a folder on disk (`folder.ts`, File System Access) or the local helper
 *     (`helperMirror.ts`): one `.pdbrush` file per brush; survives cleared site data, moves between machines.
 *
 * `BrushLibrary` keeps both in step: every save / delete goes to the KV store and the mirror; `sync()` reads
 * the mirror and picks up files added, changed or removed outside the app. The ids that were last seen in the
 * mirror are remembered (`meta.mirrored`), so "missing from the folder" can be told apart from "not written
 * there yet" (saved while the folder was unavailable).
 *
 * Pure TypeScript over injected interfaces: no DOM, testable in node.
 */
import { newId } from '../../core/ids';
import { BRUSH_EXTENSION, normalisePreset, presetFileName, presetFromAny, serialisePreset, type BrushPreset } from './format';

// ---------------------------------------------------------------------------------------------
// key-value store

export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix?: string): Promise<string[]>;
}

/** In-memory KV (tests, and the fallback when IndexedDB is unavailable). Values are structured-cloned. */
export class MemoryKV implements KV {
  readonly map = new Map<string, unknown>();
  async get<T>(key: string) {
    const v = this.map.get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }
  async set(key: string, value: unknown) {
    this.map.set(key, structuredClone(value));
  }
  async delete(key: string) {
    this.map.delete(key);
  }
  async keys(prefix = '') {
    return [...this.map.keys()].filter((k) => k.startsWith(prefix));
  }
}

// ---------------------------------------------------------------------------------------------
// mirror (folder or helper)

export interface MirrorFile {
  name: string;
  read(): Promise<string>;
}

export interface Mirror {
  kind: 'folder' | 'helper';
  /** Shown in the panel ("Brushes" folder, helper root). */
  label: string;
  list(): Promise<MirrorFile[]>;
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
}

export const isPresetFileName = (n: string) => n.toLowerCase().endsWith(BRUSH_EXTENSION) || n.toLowerCase().endsWith('.pdpreset.json');

// ---------------------------------------------------------------------------------------------
// library

export interface LibraryMeta {
  /** Display order (ids); presets not listed go after, newest first. */
  order: string[];
  /** Most recently used first. */
  recent: string[];
  /** id -> file name in the mirror as of the last sync / write. */
  mirrored: Record<string, string>;
  /** Persistent storage asked for (navigator.storage.persist) after the first save. */
  persistAsked?: boolean;
}

const META = 'meta';
const PRESET = 'preset:';

export interface SyncReport {
  added: number;
  updated: number;
  removed: number;
  written: number;
  errors: string[];
}

export class BrushLibrary {
  presets: BrushPreset[] = [];
  meta: LibraryMeta = { order: [], recent: [], mirrored: {} };
  mirror: Mirror | null = null;
  /** Last mirror error (permission lost, helper gone...). */
  mirrorError: string | null = null;
  private listeners = new Set<() => void>();

  constructor(readonly kv: KV) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }

  async load(): Promise<void> {
    const meta = await this.kv.get<LibraryMeta>(META);
    this.meta = { order: [], recent: [], mirrored: {}, ...(meta ?? {}) };
    const keys = await this.kv.keys(PRESET);
    const out: BrushPreset[] = [];
    for (const k of keys) {
      const raw = await this.kv.get<Record<string, unknown>>(k);
      if (!raw) continue;
      try {
        out.push(normalisePreset(raw));
      } catch {
        /* skip a broken record */
      }
    }
    this.presets = out;
    this.emit();
  }

  get(id: string): BrushPreset | undefined {
    return this.presets.find((p) => p.id === id);
  }

  private async saveMeta() {
    await this.kv.set(META, this.meta);
  }

  /** Store (add or replace) a preset in the KV store and the mirror. */
  async put(p: BrushPreset, opts: { touch?: boolean } = {}): Promise<void> {
    if (opts.touch !== false) p.modified = new Date().toISOString();
    const i = this.presets.findIndex((x) => x.id === p.id);
    const prev = i >= 0 ? this.presets[i] : undefined;
    if (i >= 0) this.presets[i] = p;
    else this.presets.push(p);
    await this.kv.set(PRESET + p.id, JSON.parse(serialisePreset(p)));
    if (!prev && !this.meta.order.includes(p.id)) this.meta.order.push(p.id);
    await this.writeMirror(p);
    await this.saveMeta();
    this.emit();
  }

  async putMany(list: BrushPreset[]): Promise<void> {
    for (const p of list) await this.put(p, { touch: false });
  }

  async remove(id: string): Promise<BrushPreset | undefined> {
    const p = this.get(id);
    if (!p) return undefined;
    this.presets = this.presets.filter((x) => x.id !== id);
    await this.kv.delete(PRESET + id);
    const file = this.meta.mirrored[id];
    if (this.mirror && file) {
      try {
        await this.mirror.remove(file);
        delete this.meta.mirrored[id];
      } catch (e) {
        this.mirrorError = String((e as Error).message ?? e);
      }
    }
    this.meta.order = this.meta.order.filter((x) => x !== id);
    this.meta.recent = this.meta.recent.filter((x) => x !== id);
    await this.saveMeta();
    this.emit();
    return p;
  }

  async setOrder(ids: string[]) {
    this.meta.order = ids;
    await this.saveMeta();
    this.emit();
  }

  async markUsed(id: string) {
    this.meta.recent = [id, ...this.meta.recent.filter((x) => x !== id)].slice(0, 8);
    await this.saveMeta();
    this.emit();
  }

  async setFlag(key: 'persistAsked', v: boolean) {
    this.meta[key] = v;
    await this.saveMeta();
  }

  private async writeMirror(p: BrushPreset) {
    if (!this.mirror) return;
    const name = presetFileName(p);
    const old = this.meta.mirrored[p.id];
    try {
      await this.mirror.write(name, serialisePreset(p));
      if (old && old !== name) await this.mirror.remove(old).catch(() => undefined);
      this.meta.mirrored[p.id] = name;
      this.mirrorError = null;
    } catch (e) {
      this.mirrorError = String((e as Error).message ?? e);
    }
  }

  /** Attach a mirror (or detach with null). Call sync() afterwards to merge. */
  setMirror(m: Mirror | null) {
    if (m?.kind !== this.mirror?.kind || m?.label !== this.mirror?.label) this.meta.mirrored = {};
    this.mirror = m;
    this.mirrorError = null;
    this.emit();
  }

  /**
   * Merge with the mirror: files added outside are imported, newer files replace older records, records
   * missing from the mirror that were there before are deleted, records never written there are written.
   */
  async sync(): Promise<SyncReport> {
    const r: SyncReport = { added: 0, updated: 0, removed: 0, written: 0, errors: [] };
    const m = this.mirror;
    if (!m) return r;
    let files: MirrorFile[];
    try {
      files = (await m.list()).filter((f) => isPresetFileName(f.name));
    } catch (e) {
      this.mirrorError = String((e as Error).message ?? e);
      r.errors.push(this.mirrorError);
      this.emit();
      return r;
    }
    const seen = new Map<string, { p: BrushPreset; file: string; rewrite: boolean }>();
    for (const f of files) {
      let p: BrushPreset;
      try {
        p = presetFromAny(await f.read(), {}, f.name);
      } catch (e) {
        r.errors.push(`${f.name}: ${(e as Error).message}`);
        continue;
      }
      let rewrite = !f.name.toLowerCase().endsWith(BRUSH_EXTENSION);
      if (seen.has(p.id)) {
        // a copied file: the second one becomes its own brush (rewritten under the new id)
        p.id = newId('bp');
        rewrite = true;
      }
      if (rewrite) await m.remove(f.name).catch(() => undefined);
      seen.set(p.id, { p, file: rewrite ? '' : f.name, rewrite });
    }
    const local = new Map(this.presets.map((p) => [p.id, p]));
    const mirrored: Record<string, string> = {};
    for (const [id, { p, file, rewrite }] of seen) {
      mirrored[id] = file;
      const mine = local.get(id);
      if (!mine) {
        this.presets.push(p);
        await this.kv.set(PRESET + id, JSON.parse(serialisePreset(p)));
        if (!this.meta.order.includes(id)) this.meta.order.push(id);
        if (rewrite) {
          delete this.meta.mirrored[id];
          await this.writeMirror(p);
          mirrored[id] = this.meta.mirrored[id] ?? '';
        }
        r.added++;
      } else if (p.modified > mine.modified) {
        this.presets[this.presets.indexOf(mine)] = p;
        await this.kv.set(PRESET + id, JSON.parse(serialisePreset(p)));
        r.updated++;
      } else if (mine.modified > p.modified) {
        this.meta.mirrored[id] = file;
        await this.writeMirror(mine);
        mirrored[id] = this.meta.mirrored[id];
        r.written++;
      }
    }
    for (const p of [...this.presets]) {
      if (seen.has(p.id)) continue;
      if (this.meta.mirrored[p.id]) {
        // it was in the mirror before and is gone now: deleted outside the app
        this.presets = this.presets.filter((x) => x !== p);
        await this.kv.delete(PRESET + p.id);
        this.meta.order = this.meta.order.filter((x) => x !== p.id);
        r.removed++;
      } else {
        await this.writeMirror(p);
        if (this.meta.mirrored[p.id]) {
          mirrored[p.id] = this.meta.mirrored[p.id];
          r.written++;
        }
      }
    }
    for (const k of Object.keys(mirrored)) if (!mirrored[k]) delete mirrored[k];
    this.meta.mirrored = mirrored;
    await this.saveMeta();
    this.emit();
    return r;
  }
}

// ---------------------------------------------------------------------------------------------
// display helpers (pure)

/** Favourites first (in library order), then the rest in library order; unknown ids newest first. */
export function displayOrder(presets: readonly BrushPreset[], order: readonly string[]): BrushPreset[] {
  const pos = new Map(order.map((id, i) => [id, i]));
  const rank = (p: BrushPreset) => pos.get(p.id) ?? Number.MAX_SAFE_INTEGER - Date.parse(p.created || '0') / 1e3;
  return [...presets].sort((a, b) => Number(b.favourite) - Number(a.favourite) || rank(a) - rank(b));
}

/** Matches a search string against name, tags and folder (all words must match). */
export function matchesSearch(p: BrushPreset, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${p.name} ${p.tags.join(' ')} ${p.folder}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Move `id` to sit before `beforeId` (null = to the end) in an order list covering `all` ids. */
export function reorder(order: readonly string[], all: readonly string[], id: string, beforeId: string | null): string[] {
  const full = [...order.filter((x) => all.includes(x)), ...all.filter((x) => !order.includes(x))].filter((x) => x !== id);
  const i = beforeId ? full.indexOf(beforeId) : -1;
  if (i < 0) full.push(id);
  else full.splice(i, 0, id);
  return full;
}
