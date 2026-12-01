/**
 * Where rendered files go (spec "export" > Where files go), chosen automatically:
 *   helper  - the local helper is running: files are POSTed and written to <project>/renders/<job>/
 *   folder  - File System Access API: written into a folder the artist picks (Chrome, Edge)
 *   zip     - fallback: everything is collected into one stored zip and downloaded at the end
 */
import { Zip, ZipPassThrough } from 'fflate';
import { isSafeRelativePath, safeFilePart } from '../naming';
import { helperWriteFrame, probeHelper, type HelperInfo } from './helperClient';

export type SinkKind = 'helper' | 'folder' | 'zip';

export interface FrameSink {
  readonly kind: SinkKind;
  /** Short description for the indicator, e.g. "helper: C:/proj/renders/shot". */
  readonly label: string;
  write(path: string, data: Uint8Array | Blob): Promise<void>;
  /** Finish (zip: download). Returns a description of where the files are. */
  finish(): Promise<string>;
  abort(): void;
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function checkPath(path: string) {
  if (!isSafeRelativePath(path)) throw new Error(`Unsafe output path "${path}"`);
}

export class HelperSink implements FrameSink {
  readonly kind = 'helper';
  readonly label: string;
  constructor(readonly job: string, info: HelperInfo) {
    this.label = `helper → ${info.root.replace(/\\/g, '/')}/renders/${job}/`;
  }
  async write(path: string, data: Uint8Array | Blob) {
    checkPath(path);
    await helperWriteFrame(this.job, path, data);
  }
  async finish() {
    return this.label.replace(/^helper → /, '');
  }
  abort() {}
}

type DirHandle = FileSystemDirectoryHandle;

export class FolderSink implements FrameSink {
  readonly kind = 'folder';
  readonly label: string;
  constructor(private dir: DirHandle, readonly job: string) {
    this.label = `folder → ${dir.name}/${job}/`;
  }
  private async subdir(parts: string[]): Promise<DirHandle> {
    let d = await this.dir.getDirectoryHandle(this.job, { create: true });
    for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
    return d;
  }
  async write(path: string, data: Uint8Array | Blob) {
    checkPath(path);
    const parts = path.split(/[\\/]/);
    const name = parts.pop()!;
    const d = await this.subdir(parts);
    const fh = await d.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(data as FileSystemWriteChunkType);
    await w.close();
  }
  async finish() {
    return this.label.replace(/^folder → /, '');
  }
  abort() {}
}

/** Streams a stored (uncompressed) zip; frames are kept as their encoded bytes only. */
export class ZipSink implements FrameSink {
  readonly kind = 'zip';
  readonly label: string;
  private zip: Zip;
  private chunks: Uint8Array[] = [];
  private done: Promise<void>;
  private count = 0;
  constructor(readonly job: string, private download = true) {
    this.label = `zip download → ${job}.zip`;
    let resolve!: () => void, reject!: (e: Error) => void;
    this.done = new Promise((res, rej) => ((resolve = res), (reject = rej)));
    this.zip = new Zip((err, chunk, final) => {
      if (err) return reject(err);
      this.chunks.push(chunk);
      if (final) resolve();
    });
  }
  async write(path: string, data: Uint8Array | Blob) {
    checkPath(path);
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
    const f = new ZipPassThrough(`${this.job}/${path}`);
    this.zip.add(f);
    f.push(bytes, true);
    this.count++;
  }
  /** The finished zip (also downloaded unless constructed with download = false). */
  blob: Blob | null = null;
  async finish() {
    this.zip.end();
    await this.done;
    this.blob = new Blob(this.chunks as BlobPart[], { type: 'application/zip' });
    if (this.download) downloadBlob(this.blob, `${this.job}.zip`);
    return `${this.job}.zip (${this.count} files)`;
  }
  abort() {
    try {
      this.zip.terminate();
    } catch {
      /* ignore */
    }
  }
}

export interface SinkChoice {
  kind: SinkKind;
  helper: HelperInfo | null;
  folderApi: boolean;
}

export const hasFolderApi = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

/** What is available right now (helper probe + feature check). */
export async function detectSinks(): Promise<SinkChoice> {
  const helper = await probeHelper();
  const folderApi = hasFolderApi();
  return { kind: helper ? 'helper' : folderApi ? 'folder' : 'zip', helper, folderApi };
}

/** Remembered folder for the session (asked once). */
let pickedDir: DirHandle | null = null;
export const pickedFolderName = () => pickedDir?.name ?? null;

/** Must be called from a user gesture (click). */
export async function pickOutputFolder(): Promise<DirHandle | null> {
  const w = window as unknown as { showDirectoryPicker?: (o?: object) => Promise<DirHandle> };
  if (!w.showDirectoryPicker) return null;
  try {
    pickedDir = await w.showDirectoryPicker({ id: 'pd-renders', mode: 'readwrite' });
  } catch {
    return null; // cancelled
  }
  return pickedDir;
}

/** Create the sink for a job. Folder mode asks for a folder if none was picked yet (needs a user gesture). */
export async function createSink(kind: SinkKind, job: string, helper: HelperInfo | null): Promise<FrameSink> {
  const name = safeFilePart(job);
  if (kind === 'helper') {
    if (!helper) throw new Error('The local helper is not running (npm run helper)');
    return new HelperSink(name, helper);
  }
  if (kind === 'folder') {
    const dir = pickedDir ?? (await pickOutputFolder());
    if (!dir) throw new Error('No output folder chosen');
    return new FolderSink(dir, name);
  }
  return new ZipSink(name);
}
