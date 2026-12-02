/**
 * Bringing a library preset's Look into a project (pure; the editor wraps the result in one undo step).
 * Looks are matched by content hash (`lookContentHash`), so using the same brush twice reuses one Look.
 * A project Look made from a preset carries `libraryPreset: { id, hash }`; when the library version of
 * that preset has changed, the editor offers "Update Look in this project".
 */
import { newId } from '../../core/ids';
import type { Asset, CurveAsset, Look, PDDocument } from '../../core/types';
import { hashText, lookContentHash, type BrushPreset } from './format';

export interface LibraryLink {
  id: string;
  hash: string;
}

export type LookPlan =
  /** A Look with the same content is already in the project. */
  | { kind: 'existing'; lookId: string; outdated?: undefined }
  /** Add this Look (with its curves / assets, ids fresh). `outdated` = a project Look from an older version of the preset. */
  | { kind: 'add'; look: Look; curves: CurveAsset[]; assets: Asset[]; outdated?: string };

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const projectLookHash = (doc: PDDocument, look: Look) => lookContentHash(look, doc.curves, doc.assets);

export function linkOf(look: Look): LibraryLink | undefined {
  const l = look.libraryPreset as LibraryLink | undefined;
  return l && typeof l.id === 'string' ? l : undefined;
}

const assetKey = (a: Asset) => hashText(String(a.dataUrl ?? a.file ?? a.id));

export function planLook(doc: PDDocument, p: BrushPreset): LookPlan | null {
  if (!p.look) return null;
  const hash = lookContentHash(p.look, p.curves, p.assets);
  const same = doc.looks.find((l) => projectLookHash(doc, l) === hash);
  if (same) return { kind: 'existing', lookId: same.id };
  const outdated = doc.looks.find((l) => linkOf(l)?.id === p.id);
  // fresh ids; an image already in the project (same data) is reused instead of added again
  const map = new Map<string, string>();
  const curves = p.curves.map((c) => {
    const n = clone(c);
    n.id = newId('crv');
    map.set(c.id, n.id);
    return n;
  });
  const have = new Map(doc.assets.map((a) => [assetKey(a), a.id]));
  const assets: Asset[] = [];
  for (const a of p.assets) {
    const existing = have.get(assetKey(a));
    if (existing) {
      map.set(a.id, existing);
      continue;
    }
    const n = clone(a);
    n.id = newId('a');
    map.set(a.id, n.id);
    assets.push(n);
  }
  const remap = (v: unknown): unknown =>
    typeof v === 'string' ? map.get(v) ?? v : Array.isArray(v) ? v.map(remap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x)])) : v;
  const look = remap(clone(p.look)) as Look;
  look.id = newId('lk');
  look.name = uniqueLookName(doc, p.look.name || p.name);
  look.libraryPreset = { id: p.id, hash } satisfies LibraryLink;
  return { kind: 'add', look, curves, assets, outdated: outdated?.id };
}

function uniqueLookName(doc: PDDocument, base: string): string {
  const names = new Set(doc.looks.map((l) => l.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Project Looks linked to a preset whose content differs from the library version (for "Update Look"). */
export function outdatedLooks(doc: PDDocument, p: BrushPreset): Look[] {
  if (!p.look) return [];
  const hash = lookContentHash(p.look, p.curves, p.assets);
  return doc.looks.filter((l) => linkOf(l)?.id === p.id && projectLookHash(doc, l) !== hash);
}
