/**
 * Library folder on disk through the File System Access API: one `.pdbrush` per brush. Written against the
 * small `DirectoryLike` subset of FileSystemDirectoryHandle so tests can pass a mocked handle (a real folder
 * picker cannot be driven by script).
 */
import type { Mirror, MirrorFile } from './library';

export interface FileLike {
  kind?: 'file';
  name?: string;
  getFile(): Promise<{ text(): Promise<string> }>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

export interface DirectoryLike {
  name: string;
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string }>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileLike>;
  removeEntry(name: string): Promise<void>;
  queryPermission?(d: { mode: 'readwrite' | 'read' }): Promise<PermissionState>;
  requestPermission?(d: { mode: 'readwrite' | 'read' }): Promise<PermissionState>;
}

export class FolderMirror implements Mirror {
  readonly kind = 'folder' as const;
  constructor(readonly dir: DirectoryLike) {}

  get label() {
    return this.dir.name;
  }

  async list(): Promise<MirrorFile[]> {
    const out: MirrorFile[] = [];
    for await (const e of this.dir.values()) {
      if (e.kind !== 'file') continue;
      const name = e.name;
      out.push({ name, read: async () => (await (await this.dir.getFileHandle(name)).getFile()).text() });
    }
    return out;
  }

  async write(name: string, text: string) {
    const h = await this.dir.getFileHandle(name, { create: true });
    const w = await h.createWritable();
    await w.write(text);
    await w.close();
  }

  async remove(name: string) {
    try {
      await this.dir.removeEntry(name);
    } catch (e) {
      if ((e as DOMException)?.name !== 'NotFoundError') throw e;
    }
  }
}

/** Permission state of a remembered folder: 'granted', or 'prompt' (one click asks again), or 'denied'. */
export async function folderPermission(dir: DirectoryLike, ask: boolean): Promise<PermissionState> {
  if (!dir.queryPermission) return 'granted';
  const now = await dir.queryPermission({ mode: 'readwrite' });
  if (now === 'granted' || !ask || !dir.requestPermission) return now;
  return dir.requestPermission({ mode: 'readwrite' });
}

/** An in-memory DirectoryLike (tests and dev checks). */
export function memoryDirectory(name = 'Brushes', files = new Map<string, string>()): DirectoryLike & { files: Map<string, string> } {
  return {
    name,
    files,
    async *values() {
      for (const n of [...files.keys()]) yield { kind: 'file' as const, name: n };
    },
    async getFileHandle(n: string, opts?: { create?: boolean }) {
      if (!files.has(n) && !opts?.create) throw Object.assign(new Error(`${n} not found`), { name: 'NotFoundError' });
      return {
        getFile: async () => ({ text: async () => files.get(n) ?? '' }),
        createWritable: async () => {
          let buf = '';
          return { write: async (d: string) => void (buf += d), close: async () => void files.set(n, buf) };
        },
      };
    },
    async removeEntry(n: string) {
      if (!files.delete(n)) throw Object.assign(new Error(`${n} not found`), { name: 'NotFoundError' });
    },
  };
}
