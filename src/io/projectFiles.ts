/**
 * Open / Save / Save As / Save As New Version for project files, with the File System Access API
 * where available (Chrome, Edge) and downloads/uploads elsewhere.
 *
 *   .pdraw        zip package (package/pdraw.ts)
 *   .pdraw.json   single file, arrays inline (small projects, diffing)
 *   folder        the package tree written into a folder (open folder / save to folder)
 */
import type { PDDocument } from '../core/types';
import { parseDocument, serializeDocument } from '../core/serialize';
import { nextVersionName, splitProjectName } from './naming';
import { documentToPackage, packageToDocument, PROJECT_JSON, readPdraw, writePdraw, type PackageFiles } from './package/pdraw';
import { assertValidDocument } from './schema';
import { downloadBlob } from './render/sinks';

type FileHandle = FileSystemFileHandle;
type DirHandle = FileSystemDirectoryHandle;

export type ProjectLocation =
  | { kind: 'file'; handle: FileHandle; name: string }
  | { kind: 'folder'; handle: DirHandle; name: string }
  | { kind: 'download'; name: string };

let current: ProjectLocation | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export const currentLocation = () => current;
export function onLocationChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function resetLocation() {
  current = null;
  changed();
}

/** Base name used for render file names ("shot" for shot.pdraw). */
export function projectBaseName(doc?: PDDocument): string {
  if (current) return splitProjectName(current.name).base;
  return String(doc?.settings.name ?? 'drawing');
}

const w = () => window as unknown as {
  showOpenFilePicker?: (o?: object) => Promise<FileHandle[]>;
  showSaveFilePicker?: (o?: object) => Promise<FileHandle>;
  showDirectoryPicker?: (o?: object) => Promise<DirHandle>;
};
export const hasFileSystemAccess = () => typeof window !== 'undefined' && !!w().showSaveFilePicker;

const PICKER_TYPES = [
  { description: 'Particle Drawing package', accept: { 'application/zip': ['.pdraw'] } },
  { description: 'Particle Drawing single-file JSON', accept: { 'application/json': ['.json'] } },
];

const isJsonName = (name: string) => name.toLowerCase().endsWith('.json');

/** Read a project from bytes by its name (.pdraw zip or JSON). */
export function readProjectBytes(bytes: Uint8Array, name: string): PDDocument {
  if (!isJsonName(name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return readPdraw(bytes);
  const text = new TextDecoder().decode(bytes);
  assertValidDocument(JSON.parse(text));
  return parseDocument(text);
}

export function projectBytes(doc: PDDocument, name: string, preview?: Uint8Array): Uint8Array {
  return isJsonName(name) ? new TextEncoder().encode(serializeDocument(doc)) : writePdraw(doc, { preview });
}

/** File > Open with the picker. Returns null when cancelled or when the API is missing. */
export async function openWithPicker(): Promise<{ doc: PDDocument; name: string } | null> {
  const api = w();
  if (!api.showOpenFilePicker) return null;
  let handle: FileHandle;
  try {
    [handle] = await api.showOpenFilePicker({ id: 'pd-project', types: PICKER_TYPES, multiple: false });
  } catch {
    return null;
  }
  const file = await handle.getFile();
  const doc = readProjectBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  current = { kind: 'file', handle, name: file.name };
  changed();
  return { doc, name: file.name };
}

/** Remember a project that was opened without a handle (upload). */
export function setDownloadLocation(name: string) {
  current = { kind: 'download', name };
  changed();
}

async function readTree(dir: DirHandle, prefix = '', out: PackageFiles = new Map()): Promise<PackageFiles> {
  for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (name.startsWith('.')) continue;
    if (h.kind === 'directory') {
      if (!prefix && !['buffers', 'assets', 'thumbs'].includes(name)) continue;
      await readTree(h as DirHandle, `${prefix}${name}/`, out);
    } else if (prefix || name === PROJECT_JSON) {
      out.set(`${prefix}${name}`, new Uint8Array(await (await (h as FileHandle).getFile()).arrayBuffer()));
    }
  }
  return out;
}

export async function openFolder(): Promise<{ doc: PDDocument; name: string } | null> {
  const api = w();
  if (!api.showDirectoryPicker) throw new Error('Opening a project folder needs the File System Access API (Chrome or Edge)');
  let dir: DirHandle;
  try {
    dir = await api.showDirectoryPicker({ id: 'pd-project-folder', mode: 'readwrite' });
  } catch {
    return null;
  }
  const doc = packageToDocument(await readTree(dir));
  current = { kind: 'folder', handle: dir, name: dir.name };
  changed();
  return { doc, name: dir.name };
}

async function writeTree(dir: DirHandle, files: PackageFiles) {
  for (const [path, bytes] of files) {
    const parts = path.split('/');
    const name = parts.pop()!;
    let d = dir;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
    const fh = await d.getFileHandle(name, { create: true });
    const wr = await fh.createWritable();
    await wr.write(bytes as FileSystemWriteChunkType);
    await wr.close();
  }
}

async function writeHandle(handle: FileHandle, bytes: Uint8Array) {
  const wr = await handle.createWritable();
  await wr.write(bytes as FileSystemWriteChunkType);
  await wr.close();
}

export interface SaveOptions {
  mode: 'save' | 'saveAs' | 'version' | 'folder';
  preview?: Uint8Array;
  /** Suggested name when there is no current location. */
  defaultName?: string;
}

/** Save. Returns a description of where it went, or null when cancelled. */
export async function saveProject(doc: PDDocument, opts: SaveOptions): Promise<string | null> {
  const api = w();
  if (opts.mode === 'folder') {
    if (!api.showDirectoryPicker) throw new Error('Saving to a folder needs the File System Access API (Chrome or Edge)');
    let dir: DirHandle;
    try {
      dir = await api.showDirectoryPicker({ id: 'pd-project-folder', mode: 'readwrite' });
    } catch {
      return null;
    }
    await writeTree(dir, documentToPackage(doc, { preview: opts.preview }));
    current = { kind: 'folder', handle: dir, name: dir.name };
    changed();
    return `folder ${dir.name}/`;
  }
  if (opts.mode === 'save' && current?.kind === 'file') {
    await writeHandle(current.handle, projectBytes(doc, current.name, opts.preview));
    return current.name;
  }
  if (opts.mode === 'save' && current?.kind === 'folder') {
    await writeTree(current.handle, documentToPackage(doc, { preview: opts.preview }));
    return `folder ${current.name}/`;
  }
  let suggested = current?.name ?? opts.defaultName ?? 'drawing.pdraw';
  if (opts.mode === 'version') {
    const { base, ext } = splitProjectName(suggested);
    suggested = `${nextVersionName(base)}${current?.kind === 'folder' ? '' : ext || '.pdraw'}`;
    if (current?.kind === 'folder') {
      // sibling folders cannot be reached from a folder handle: ask where to put the new version
      if (!api.showDirectoryPicker) throw new Error('Needs the File System Access API');
      let parent: DirHandle;
      try {
        parent = await api.showDirectoryPicker({ id: 'pd-project-folder', mode: 'readwrite' });
      } catch {
        return null;
      }
      const dir = await parent.getDirectoryHandle(suggested, { create: true });
      await writeTree(dir, documentToPackage(doc, { preview: opts.preview }));
      current = { kind: 'folder', handle: dir, name: suggested };
      changed();
      return `folder ${parent.name}/${suggested}/`;
    }
  }
  if (api.showSaveFilePicker) {
    let handle: FileHandle;
    try {
      handle = await api.showSaveFilePicker({
        id: 'pd-project',
        suggestedName: suggested,
        types: isJsonName(suggested) ? [PICKER_TYPES[1], PICKER_TYPES[0]] : PICKER_TYPES,
        ...(current?.kind === 'file' ? { startIn: current.handle } : {}),
      });
    } catch {
      return null;
    }
    await writeHandle(handle, projectBytes(doc, handle.name, opts.preview));
    current = { kind: 'file', handle, name: handle.name };
    changed();
    return handle.name;
  }
  // no File System Access: download
  const bytes = projectBytes(doc, suggested, opts.preview);
  downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: isJsonName(suggested) ? 'application/json' : 'application/zip' }), suggested);
  current = { kind: 'download', name: suggested };
  changed();
  return `${suggested} (downloaded)`;
}
