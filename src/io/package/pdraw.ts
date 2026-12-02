/**
 * The .pdraw project package (spec "format"): a zip stored uncompressed, or the same tree as an
 * open folder.
 *
 *   myshot.pdraw
 *   ├─ project.json        everything except bulk arrays (pretty JSON, versioned)
 *   ├─ buffers/*.bin       little-endian float arrays (stroke points, raw samples, normals, fields)
 *   ├─ assets/             original asset files (sprites, images, audio)
 *   └─ thumbs/preview.png  optional preview
 *
 * In memory the document keeps inline arrays and data URLs (DECISIONS 3); this module converts.
 */
import { unzipSync, zipSync, type Zippable } from 'fflate';
import { loadDocument } from '../../core/serialize';
import type { Asset, PDDocument } from '../../core/types';
import { assertValidDocument } from '../schema';
import { safeFilePart } from '../naming';
import { packBuffers, unpackBuffers } from './buffers';

export const PROJECT_JSON = 'project.json';
export const PREVIEW_PATH = 'thumbs/preview.png';

/** File tree of a package: relative path -> bytes. */
export type PackageFiles = Map<string, Uint8Array>;

/**
 * Extra package sections (e.g. fluid sim caches under `sims/`, io/sims.io.ts): `write` adds files for a
 * document, `read` restores them after the document is loaded. Registered by the owning module.
 */
export interface PackageSection {
  id: string;
  write(doc: PDDocument, files: PackageFiles): void;
  read(files: PackageFiles, doc: PDDocument): void;
}
export const packageSections: PackageSection[] = [];
export function registerPackageSection(s: PackageSection): void {
  const i = packageSections.findIndex((x) => x.id === s.id);
  if (i >= 0) packageSections[i] = s;
  else packageSections.push(s);
}

const enc = new TextEncoder();
const dec = new TextDecoder();

const MIME_EXT: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg',
  'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/wave': '.wav', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/flac': '.flac',
  'application/json': '.json',
  // imported models (mesh surfaces, io/gltf.io.ts)
  'model/gltf-binary': '.glb', 'model/gltf+json': '.gltf', 'model/obj': '.obj',
};
const EXT_MIME: Record<string, string> = Object.fromEntries(Object.entries(MIME_EXT).map(([m, e]) => [e, m]));

export function dataUrlToBytes(url: string): { bytes: Uint8Array; mime: string } {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url);
  if (!m) throw new Error('Not a data URL');
  const mime = m[1] || 'application/octet-stream';
  if (m[2]) {
    const bin = atob(m[3]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, mime };
  }
  return { bytes: enc.encode(decodeURIComponent(m[3])), mime };
}

export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return `data:${mime};base64,${btoa(bin)}`;
}

function assetPath(a: Asset, mime: string, used: Set<string>): string {
  if (typeof a.file === 'string' && a.file.startsWith('assets/') && !a.file.includes('..') && !used.has(a.file)) return a.file;
  const ext = MIME_EXT[mime] ?? '';
  const base = safeFilePart(String(a.name ?? a.id)).replace(/\.[a-z0-9]{2,4}$/i, '');
  let p = `assets/${base}${ext}`;
  for (let i = 2; used.has(p); i++) p = `assets/${base}_${i}${ext}`;
  return p;
}

/** Document -> package file tree. */
export function documentToPackage(doc: PDDocument, opts: { preview?: Uint8Array } = {}): PackageFiles {
  const { json, files } = packBuffers(doc);
  const used = new Set<string>();
  for (const a of (json.assets as Asset[]) ?? []) {
    if (typeof a.dataUrl !== 'string' || !a.dataUrl.startsWith('data:')) continue;
    const { bytes, mime } = dataUrlToBytes(a.dataUrl);
    const path = assetPath(a, a.mime ?? mime, used);
    used.add(path);
    files.set(path, bytes);
    a.file = path;
    if (!MIME_EXT[a.mime ?? mime]) a.mime ??= mime; // otherwise the extension says it
    delete a.dataUrl;
  }
  files.set(PROJECT_JSON, enc.encode(JSON.stringify(json, null, 1)));
  if (opts.preview) files.set(PREVIEW_PATH, opts.preview);
  for (const sec of packageSections) sec.write(doc, files);
  return files;
}

/** Package file tree -> document (migrated, normalised, schema-validated). */
export function packageToDocument(files: PackageFiles): PDDocument {
  const pj = files.get(PROJECT_JSON);
  if (!pj) throw new Error('Not a Particle Drawing package (no project.json)');
  const json = JSON.parse(dec.decode(pj)) as Record<string, unknown>;
  assertValidDocument(json);
  unpackBuffers(json, (p) => files.get(p));
  for (const a of (json.assets as Asset[]) ?? []) {
    if (typeof a.file !== 'string' || a.dataUrl) continue;
    const bytes = files.get(a.file);
    if (!bytes) continue; // keep the reference; the file may live next to the project
    const ext = a.file.slice(a.file.lastIndexOf('.')).toLowerCase();
    a.dataUrl = bytesToDataUrl(bytes, a.mime ?? EXT_MIME[ext] ?? 'application/octet-stream');
  }
  const doc = loadDocument(json);
  for (const sec of packageSections) sec.read(files, doc);
  return doc;
}

/** Zip (stored, level 0, for fast saves). */
export function zipPackage(files: PackageFiles): Uint8Array {
  const tree: Zippable = {};
  for (const [path, bytes] of files) tree[path] = [bytes, { level: 0 }];
  return zipSync(tree, { level: 0 });
}

export function unzipPackage(bytes: Uint8Array): PackageFiles {
  const out = unzipSync(bytes);
  return new Map(Object.entries(out).filter(([p]) => !p.endsWith('/')));
}

export const writePdraw = (doc: PDDocument, opts: { preview?: Uint8Array } = {}): Uint8Array => zipPackage(documentToPackage(doc, opts));
export const readPdraw = (bytes: Uint8Array): PDDocument => packageToDocument(unzipPackage(bytes));

/** True when bytes start with a zip local header. */
export const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
