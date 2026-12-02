/**
 * Brush library editor state (Zustand) around one `BrushLibrary` (io/brushlib): IndexedDB primary store, an
 * optional folder (File System Access, handle remembered in IndexedDB) or local-helper mirror, built-in
 * starters, thumbnails, the preset the current brush came from, import collisions and delete-undo.
 */
import { create } from 'zustand';
import { createBrush } from '../../core';
import { duplicatePreset, planImport, collisions, presetFileName, presetFromAny, serialisePreset, type BrushPreset, type CollisionPolicy } from '../../io/brushlib/format';
import { folderPermission, FolderMirror, type DirectoryLike } from '../../io/brushlib/folder';
import { HelperMirror } from '../../io/brushlib/helperMirror';
import { openLibraryKV } from '../../io/brushlib/idb';
import { BrushLibrary, displayOrder, MemoryKV, type LibraryMeta, type SyncReport } from '../../io/brushlib/library';
import { isBuiltInId, starterPresets } from '../../io/brushlib/starters';
import { libraryToZip, presetsFromZip } from '../../io/brushlib/zip';
import { probeHelper } from '../../io/render/helperClient';
import { downloadBlob } from '../../io/render/sinks';
import { useEditor } from '../state/editorStore';
import { applyPreset, captureCurrent, captureFromStroke, updateProjectLook, type SaveOptions } from './apply';
import { renderThumbnail, thumbKey } from './thumbs';

const ACTIVE_KEY = 'pd.brushlib.active';
const MIRROR_KEY = 'pd.brushlib.mirror';
const HANDLE_KEY = 'folderHandle';

type MirrorPref = 'folder' | 'helper' | null;

export interface MirrorState {
  kind: 'folder' | 'helper';
  label: string;
  /** 'granted' = in use; 'prompt' = the browser wants one click to allow the folder again. */
  permission: PermissionState;
}

export interface LibUi {
  ready: boolean;
  presets: BrushPreset[];
  meta: LibraryMeta;
  activeId: string | null;
  mirror: MirrorState | null;
  mirrorError: string | null;
  helper: { root: string } | null;
  persisted: boolean | null;
  thumbs: Record<string, string>;
  lastDeleted: BrushPreset | null;
  pendingImport: { presets: BrushPreset[]; collisions: string[] } | null;
  lookUpdate: { presetId: string; oldLookId: string; newLookId: string } | null;
  note: string;
  lastSync: SyncReport | null;
}

const readLs = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const writeLs = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

export const useBrushLib = create<LibUi>()(() => ({
  ready: false,
  presets: [],
  meta: { order: [], recent: [], mirrored: {} },
  activeId: typeof localStorage !== 'undefined' ? readLs(ACTIVE_KEY) : null,
  mirror: null,
  mirrorError: null,
  helper: null,
  persisted: null,
  thumbs: {},
  lastDeleted: null,
  pendingImport: null,
  lookUpdate: null,
  note: '',
  lastSync: null,
}));

const set = (p: Partial<LibUi>) => useBrushLib.setState(p);
const say = (note: string) => {
  set({ note });
  useEditor.setState({ message: note });
};

let lib: BrushLibrary | null = null;
let started: Promise<BrushLibrary> | null = null;

function publish() {
  if (!lib) return;
  set({ presets: [...lib.presets], meta: { ...lib.meta }, mirrorError: lib.mirrorError });
}

/** Start (once): load IndexedDB, reconnect the folder / helper, check persistence. */
export function libraryReady(): Promise<BrushLibrary> {
  started ??= (async () => {
    const kv = openLibraryKV() ?? new MemoryKV();
    const l = new BrushLibrary(kv);
    try {
      await l.load();
    } catch (e) {
      console.warn('[brush library] IndexedDB unavailable, using memory', e);
      lib = new BrushLibrary(new MemoryKV());
      await lib.load();
    }
    lib ??= l;
    lib.subscribe(publish);
    publish();
    set({ ready: true });
    void checkPersisted();
    void reconnect(false);
    void probeHelper().then((h) => set({ helper: h ? { root: h.root } : null }));
    return lib;
  })();
  return started;
}

async function checkPersisted() {
  try {
    set({ persisted: (await navigator.storage?.persisted?.()) ?? null });
  } catch {
    set({ persisted: null });
  }
}

async function askPersist() {
  if (!lib || lib.meta.persistAsked) return;
  await lib.setFlag('persistAsked', true);
  try {
    const ok = (await navigator.storage?.persist?.()) ?? null;
    set({ persisted: ok });
  } catch {
    /* not supported */
  }
}

// ---------------------------------------------------------------------------------------------
// mirror (folder / helper)

async function attachFolder(h: DirectoryLike, ask: boolean): Promise<boolean> {
  const l = await libraryReady();
  const perm = await folderPermission(h, ask);
  set({ mirror: { kind: 'folder', label: h.name, permission: perm } });
  if (perm !== 'granted') return false;
  l.setMirror(new FolderMirror(h));
  await refresh();
  return true;
}

/** Re-attach the remembered folder / helper. `ask` = from a click (the browser may show its prompt). */
export async function reconnect(ask: boolean) {
  const l = await libraryReady();
  const pref = readLs(MIRROR_KEY) as MirrorPref;
  if (pref === 'folder') {
    const h = await l.kv.get<DirectoryLike>(HANDLE_KEY).catch(() => undefined);
    if (h) await attachFolder(h, ask);
  } else if (pref === 'helper') {
    const info = await probeHelper(1500);
    if (info) {
      l.setMirror(new HelperMirror(info.root));
      set({ mirror: { kind: 'helper', label: new HelperMirror(info.root).label, permission: 'granted' }, helper: { root: info.root } });
      await refresh();
    } else set({ mirror: { kind: 'helper', label: 'local helper (not running)', permission: 'denied' } });
  }
}

/** Pick a library folder (File System Access). */
export async function linkFolder() {
  const picker = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirectoryLike> }).showDirectoryPicker;
  if (!picker) {
    say('This browser cannot link folders (File System Access API missing): use Chrome or Edge, the local helper, or Export library.');
    return;
  }
  let h: DirectoryLike;
  try {
    h = await picker({ id: 'pd-brushes', mode: 'readwrite' });
  } catch {
    return; // cancelled
  }
  const l = await libraryReady();
  await l.kv.set(HANDLE_KEY, h).catch((e) => console.warn('[brush library] could not remember the folder', e));
  writeLs(MIRROR_KEY, 'folder');
  if (await attachFolder(h, true)) say(`Brush library linked to folder "${h.name}"`);
}

/** Use the local helper's <root>/brushes as the library location. */
export async function useHelper() {
  const info = await probeHelper(1500);
  if (!info) {
    say('The local helper is not running (npm run helper).');
    return;
  }
  writeLs(MIRROR_KEY, 'helper');
  await reconnect(false);
  say(`Brush library linked to ${info.root}/brushes (helper)`);
}

/** Test hook: link any DirectoryLike (a mocked handle) as the library folder. */
export async function linkDirectoryForTest(h: DirectoryLike) {
  writeLs(MIRROR_KEY, 'folder');
  return attachFolder(h, false);
}

export async function unlinkMirror() {
  const l = await libraryReady();
  l.setMirror(null);
  writeLs(MIRROR_KEY, null);
  await l.kv.delete(HANDLE_KEY).catch(() => undefined);
  set({ mirror: null });
  say('Library folder unlinked (brushes stay in this browser and in the folder)');
}

/** Re-read the folder / helper: picks up files added, changed or removed outside the app. */
export async function refresh(): Promise<SyncReport | null> {
  const l = await libraryReady();
  if (!l.mirror) {
    await l.load();
    return null;
  }
  const r = await l.sync();
  set({ lastSync: r });
  if (r.added || r.removed || r.updated) say(`Library refreshed: ${r.added} added, ${r.updated} updated, ${r.removed} removed`);
  if (r.errors.length) console.warn('[brush library]', r.errors);
  return r;
}

// ---------------------------------------------------------------------------------------------
// presets

export const builtIns = () => starterPresets();
export const findPreset = (id: string) => (isBuiltInId(id) ? builtIns().find((p) => p.id === id) : lib?.get(id));

/** Everything in display order: user presets (favourites first, library order), then the built-ins. */
export function allInOrder(): BrushPreset[] {
  const s = useBrushLib.getState();
  return [...displayOrder(s.presets, s.meta.order), ...builtIns()];
}

export async function selectPreset(id: string) {
  const p = findPreset(id);
  if (!p) return;
  const r = applyPreset(p);
  writeLs(ACTIVE_KEY, p.id);
  set({ activeId: p.id, lookUpdate: r.outdated && r.lookId ? { presetId: p.id, oldLookId: r.outdated, newLookId: r.lookId } : null });
  await (await libraryReady()).markUsed(p.id);
  say(`Brush "${p.name}"`);
}

export function acceptLookUpdate() {
  const u = useBrushLib.getState().lookUpdate;
  if (u && updateProjectLook(u.oldLookId, u.newLookId)) say('Look updated in this project from the library');
  set({ lookUpdate: null });
}
export const dismissLookUpdate = () => set({ lookUpdate: null });

export async function saveCurrent(o: SaveOptions, fromStroke?: string): Promise<BrushPreset | null> {
  const l = await libraryReady();
  const p = fromStroke ? captureFromStroke(fromStroke, o) : captureCurrent(o);
  if (!p) return null;
  await l.put(p);
  writeLs(ACTIVE_KEY, p.id);
  set({ activeId: p.id });
  await l.markUsed(p.id);
  say(`Saved brush "${p.name}"${l.mirror ? ` (also in ${l.mirror.label})` : ''}`);
  void askPersist();
  void ensureThumb(p, true);
  return p;
}

/** Overwrite a preset with the current settings (keeps id, name, tags, favourite, include options). */
export async function updateFromCurrent(id: string) {
  const l = await libraryReady();
  const old = l.get(id);
  if (!old) return;
  const p = captureCurrent({ name: old.name, include: old.include, tags: old.tags, folder: old.folder });
  const merged: BrushPreset = { ...old, ...p, id: old.id, created: old.created, favourite: old.favourite };
  delete merged.thumbnail;
  await l.put(merged);
  writeLs(ACTIVE_KEY, id);
  set({ activeId: id });
  say(`Updated brush "${old.name}" from the current settings`);
  void ensureThumb(merged, true);
}

export async function revertToPreset() {
  const id = useBrushLib.getState().activeId;
  if (id) await selectPreset(id);
}

export async function editPreset(id: string, patch: Partial<Pick<BrushPreset, 'name' | 'tags' | 'folder' | 'favourite'>>) {
  const l = await libraryReady();
  const p = l.get(id);
  if (!p) return;
  await l.put({ ...p, ...patch }, { touch: patch.favourite === undefined || Object.keys(patch).length > 1 });
}

export async function duplicate(id: string) {
  const l = await libraryReady();
  const p = findPreset(id);
  if (!p) return;
  const c = duplicatePreset(p, isBuiltInId(id) ? p.name : `${p.name} copy`);
  c.folder = c.folder === 'Built-in' ? '' : c.folder;
  await l.put(c);
  const order = [...l.meta.order.filter((x) => x !== c.id)];
  const at = order.indexOf(id);
  order.splice(at >= 0 ? at + 1 : order.length, 0, c.id);
  await l.setOrder(order);
  say(`Duplicated "${p.name}"`);
}

export async function removePreset(id: string) {
  const l = await libraryReady();
  const p = await l.remove(id);
  if (!p) return;
  set({ lastDeleted: p });
  if (useBrushLib.getState().activeId === id) {
    writeLs(ACTIVE_KEY, null);
    set({ activeId: null });
  }
  say(`Deleted brush "${p.name}"`);
}

export async function undoDelete() {
  const p = useBrushLib.getState().lastDeleted;
  if (!p) return;
  await (await libraryReady()).put(p, { touch: false });
  set({ lastDeleted: null });
  say(`Restored brush "${p.name}"`);
}

export async function setOrder(ids: string[]) {
  await (await libraryReady()).setOrder(ids);
}

/** Next / previous brush in display order (wraps). */
export async function stepPreset(dir: 1 | -1) {
  const all = allInOrder();
  if (!all.length) return;
  const i = all.findIndex((p) => p.id === useBrushLib.getState().activeId);
  const next = all[(i + dir + all.length) % all.length] ?? all[0];
  await selectPreset(next.id);
}

/** Slot 1..9 = the n-th brush in display order. */
export async function slotPreset(n: number) {
  const p = allInOrder()[n - 1];
  if (p) await selectPreset(p.id);
}

// ---------------------------------------------------------------------------------------------
// import / export

export function exportPreset(id: string) {
  const p = findPreset(id);
  if (!p) return;
  downloadBlob(new Blob([serialisePreset(p)], { type: 'application/json' }), presetFileName(p));
}

export function exportLibrary() {
  const s = useBrushLib.getState();
  const bytes = libraryToZip(displayOrder(s.presets, s.meta.order));
  downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `brush-library-${new Date().toISOString().slice(0, 10)}.zip`);
}

/** Import .pdbrush, old .pdpreset.json (brush or Look) and library .zip files. Collisions ask first. */
export async function importFiles(files: File[]) {
  const l = await libraryReady();
  const fallback = { ...useEditor.getState().brush } as unknown as Record<string, unknown>;
  const incoming: BrushPreset[] = [];
  const errors: string[] = [];
  for (const f of files) {
    try {
      if (/\.zip$/i.test(f.name)) {
        const r = presetsFromZip(new Uint8Array(await f.arrayBuffer()), fallback);
        incoming.push(...r.presets);
        errors.push(...r.errors);
      } else incoming.push(presetFromAny(await f.text(), fallback, f.name));
    } catch (e) {
      errors.push(`${f.name}: ${(e as Error).message}`);
    }
  }
  for (const p of incoming) if (isBuiltInId(p.id)) p.id = `bp_${p.id.slice(8)}_${Date.now().toString(36)}`;
  if (errors.length) say(`Could not import: ${errors.join('; ')}`);
  if (!incoming.length) return;
  const hits = collisions(l.presets.map((p) => p.id), incoming);
  if (hits.length) {
    set({ pendingImport: { presets: incoming, collisions: hits } });
    return;
  }
  await finishImport(incoming, 'keepBoth');
}

export async function resolveImport(policy: CollisionPolicy | null) {
  const pend = useBrushLib.getState().pendingImport;
  set({ pendingImport: null });
  if (pend && policy) await finishImport(pend.presets, policy);
}

async function finishImport(incoming: BrushPreset[], policy: CollisionPolicy) {
  const l = await libraryReady();
  const plan = planImport(l.presets, incoming, policy);
  await l.putMany(plan.put);
  say(`Imported ${plan.put.length} brush${plan.put.length === 1 ? '' : 'es'}${plan.replaced.length ? ` (${plan.replaced.length} replaced)` : ''}${plan.skipped.length ? ` (${plan.skipped.length} skipped)` : ''}`);
  void askPersist();
  for (const p of plan.put) void ensureThumb(p);
}

// ---------------------------------------------------------------------------------------------
// thumbnails

const rendering = new Set<string>();

/** Make sure a preset has a current thumbnail (cached on the preset; built-ins in IndexedDB). */
export async function ensureThumb(p: BrushPreset, force = false) {
  const key = thumbKey(p);
  const have = useBrushLib.getState().thumbs[p.id];
  if (!force && have && p.thumbnail?.key === key) return;
  if (!force && p.thumbnail?.key === key) {
    set({ thumbs: { ...useBrushLib.getState().thumbs, [p.id]: p.thumbnail.dataUrl } });
    return;
  }
  const l = await libraryReady();
  if (p.builtIn) {
    const cached = await l.kv.get<{ key: string; dataUrl: string }>(`thumb:${p.id}`).catch(() => undefined);
    if (cached?.key === key) {
      set({ thumbs: { ...useBrushLib.getState().thumbs, [p.id]: cached.dataUrl } });
      return;
    }
  }
  if (rendering.has(p.id + key)) return;
  rendering.add(p.id + key);
  try {
    const url = await renderThumbnail(p);
    if (!url) return;
    set({ thumbs: { ...useBrushLib.getState().thumbs, [p.id]: url } });
    if (p.builtIn) await l.kv.set(`thumb:${p.id}`, { key, dataUrl: url });
    else {
      const cur = l.get(p.id);
      if (cur && thumbKey(cur) === key) await l.put({ ...cur, thumbnail: { key, dataUrl: url } }, { touch: false });
    }
  } catch (e) {
    console.warn('[brush library] thumbnail failed', e);
    const n = (retries.get(p.id + key) ?? 0) + 1;
    retries.set(p.id + key, n);
    if (n <= 3) setTimeout(() => void ensureThumb(findPreset(p.id) ?? p), 3000 * n);
  } finally {
    rendering.delete(p.id + key);
  }
}
const retries = new Map<string, number>();

export function ensureAllThumbs() {
  for (const p of allInOrder()) void ensureThumb(p);
}

export const defaultBrushName = () => {
  const n = useBrushLib.getState().presets.length + 1;
  return `${useEditor.getState().brush.name && useEditor.getState().brush.name !== createBrush().name ? useEditor.getState().brush.name : 'Brush'} ${n}`;
};
