/**
 * Fluid sim caches on disk (spec "forces" > Fluid: "stored at half-float precision in the project's sims/
 * folder"). The fluid node keeps metadata (`node.sim`, engine/fluid/cache.ts SimMeta); the frames are
 * one file per sim, `sims/<simId>.bin`:
 *
 *   "PDSM" | u32 version (1) | u32 meta JSON length | meta JSON (utf-8) | deflated little-endian u16 halfs
 *
 * Saved inside the .pdraw package (package section "sims") and, for the browser autosave (which is
 * single-file JSON), in OPFS under `sims/`. A cache that is not in memory is loaded on demand from OPFS.
 * Single-file .pdraw.json saves do not carry sims (re-run after opening).
 */
import { deflateSync, inflateSync } from 'fflate';
import type { PDDocument } from '../core/types';
import { putSim, simStore, type SimData, type SimMeta } from '../engine/fluid/cache';
import { setSimLoader } from '../engine/fluid/scene';
import { registerPackageSection } from './package/pdraw';

const MAGIC = [0x50, 0x44, 0x53, 0x4d];
const enc = new TextEncoder();
const dec = new TextDecoder();

export function encodeSim(d: SimData, level: 0 | 1 | 6 = 1): Uint8Array {
  const json = enc.encode(JSON.stringify(d.meta));
  const raw = new Uint8Array(d.data.buffer, d.data.byteOffset, d.data.byteLength);
  const body = level ? deflateSync(raw, { level }) : raw;
  const out = new Uint8Array(12 + json.length + body.length);
  out.set(MAGIC, 0);
  const dv = new DataView(out.buffer);
  dv.setUint32(4, level ? 1 : 2, true);
  dv.setUint32(8, json.length, true);
  out.set(json, 12);
  out.set(body, 12 + json.length);
  return out;
}

export function decodeSim(bytes: Uint8Array): SimData {
  if (!MAGIC.every((b, i) => bytes[i] === b)) throw new Error('Not a sim cache');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = dv.getUint32(4, true);
  const len = dv.getUint32(8, true);
  const meta = JSON.parse(dec.decode(bytes.subarray(12, 12 + len))) as SimMeta;
  const body = bytes.subarray(12 + len);
  const raw = version === 1 ? inflateSync(body) : body.slice();
  const data = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  return { meta, data: data.byteOffset % 2 === 0 ? data : new Uint16Array(raw.slice().buffer) };
}

const simMetas = (doc: PDDocument): SimMeta[] =>
  doc.nodes.filter((n) => n.type === 'fluid' && (n.sim as SimMeta | undefined)?.id).map((n) => n.sim as SimMeta);

registerPackageSection({
  id: 'sims',
  write(doc, files) {
    for (const meta of simMetas(doc)) {
      const d = simStore.get(meta.id);
      if (d && d.meta.created === meta.created) files.set(meta.file || `sims/${meta.id}.bin`, encodeSim(d));
    }
  },
  read(files, doc) {
    for (const meta of simMetas(doc)) {
      const bytes = files.get(meta.file || `sims/${meta.id}.bin`);
      if (!bytes) continue;
      try {
        const d = decodeSim(bytes);
        putSim(d);
        void saveSimLocal(d);
      } catch (e) {
        console.warn('[sims] could not read', meta.file, e);
      }
    }
  },
});

// ---- OPFS (autosave companion)
async function simDir(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('sims', { create });
  } catch {
    return null;
  }
}

export async function saveSimLocal(d: SimData): Promise<boolean> {
  const dir = await simDir(true);
  if (!dir) return false;
  try {
    const fh = await dir.getFileHandle(`${d.meta.id}.bin`, { create: true });
    const w = await fh.createWritable();
    await w.write(encodeSim(d, 0) as unknown as ArrayBuffer);
    await w.close();
    return true;
  } catch (e) {
    console.warn('[sims] could not store the cache in browser storage', e);
    return false;
  }
}

export async function loadSimLocal(meta: SimMeta): Promise<SimData | null> {
  const dir = await simDir(false);
  if (!dir) return null;
  try {
    const fh = await dir.getFileHandle(`${meta.id}.bin`);
    const d = decodeSim(new Uint8Array(await (await fh.getFile()).arrayBuffer()));
    if (d.meta.created !== meta.created) return null;
    putSim(d);
    return d;
  } catch {
    return null;
  }
}

export async function deleteSimLocal(id: string): Promise<void> {
  const dir = await simDir(false);
  try {
    await dir?.removeEntry(`${id}.bin`);
  } catch {
    /* none */
  }
}

setSimLoader((meta) => void loadSimLocal(meta));
