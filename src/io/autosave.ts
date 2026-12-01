/**
 * Autosave to browser storage: OPFS when available, else localStorage. Writes a few seconds after
 * the last change and at least every 30 s while changes are pending. Restored on next launch.
 */
import { serializeDocument } from '../core/serialize';
import type { DocStore } from '../core/store';

const FILE = 'autosave.pdraw.json';
const LS_KEY = 'pd.autosave.v1';

async function opfsDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
    return await navigator.storage.getDirectory();
  } catch {
    return null;
  }
}

export async function writeAutosave(text: string): Promise<'opfs' | 'localStorage' | 'failed'> {
  const dir = await opfsDir();
  if (dir) {
    try {
      const fh = await dir.getFileHandle(FILE, { create: true });
      const w = await fh.createWritable();
      await w.write(text);
      await w.close();
      return 'opfs';
    } catch {
      /* fall through to localStorage */
    }
  }
  try {
    localStorage.setItem(LS_KEY, text);
    return 'localStorage';
  } catch {
    return 'failed';
  }
}

export async function readAutosave(): Promise<string | null> {
  const dir = await opfsDir();
  if (dir) {
    try {
      const fh = await dir.getFileHandle(FILE);
      const text = await (await fh.getFile()).text();
      if (text) return text;
    } catch {
      /* none yet */
    }
  }
  try {
    return localStorage.getItem(LS_KEY);
  } catch {
    return null;
  }
}

export async function clearAutosave(): Promise<void> {
  const dir = await opfsDir();
  try {
    await dir?.removeEntry(FILE);
  } catch {
    /* none */
  }
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* ignore */
  }
}

/** Start autosaving a store. Returns a stop function. */
export function startAutosave(store: DocStore, opts: { idleMs?: number; maxMs?: number; onSaved?: (where: string) => void } = {}): () => void {
  const idle = opts.idleMs ?? 2000;
  const max = opts.maxMs ?? 30000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstPending = 0;
  let saving = false;
  const save = async () => {
    timer = null;
    firstPending = 0;
    if (saving) return;
    saving = true;
    try {
      const where = await writeAutosave(serializeDocument(store.doc));
      opts.onSaved?.(where);
    } finally {
      saving = false;
    }
  };
  const unsub = store.subscribe(() => {
    const now = Date.now();
    if (!firstPending) firstPending = now;
    if (timer) clearTimeout(timer);
    const wait = now - firstPending >= max ? 0 : idle;
    timer = setTimeout(() => void save(), wait);
  });
  return () => {
    unsub();
    if (timer) clearTimeout(timer);
  };
}
