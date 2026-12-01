/**
 * Reference image / video for tracing and rotoscoping (spec "brush" > Reference): a locked layer with
 * its own opacity that is never rendered to files. Stored in the project so it saves:
 * `doc.settings.reference = { asset, opacity, visible, offset }`, the file in `doc.assets` (data URL).
 * Drawn by the viewport's 2D overlay (drawing/overlays.ts), mapped onto the project frame.
 */
import { mutate, newId, SETTINGS_ID, type Asset, type PDDocument } from '../../core';
import { docStore, requestRender } from '../state/session';

export interface ReferenceSettings {
  asset: string;
  opacity: number;
  visible: boolean;
  /** Video: seconds added to the frame time. */
  offset: number;
}

export function referenceOf(doc: PDDocument): ReferenceSettings | null {
  const r = doc.settings.reference as ReferenceSettings | undefined;
  return r && typeof r.asset === 'string' ? r : null;
}

const isVideo = (a: Asset | undefined) => !!a && (String(a.mime ?? '').startsWith('video/') || /^data:video\//.test(a.dataUrl ?? ''));

export async function loadReferenceFile(file: File): Promise<void> {
  if (!/^(image|video)\//.test(file.type)) throw new Error(`${file.name} is not an image or video`);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  const asset: Asset = { id: newId('ref'), name: file.name, mime: file.type, dataUrl, reference: true };
  setReference(asset, { asset: asset.id, opacity: 0.5, visible: true, offset: 0 }, 'Load reference');
}

/** Replace (or with null clear) the reference; the old reference asset is removed with it. One undo step. */
export function setReference(asset: Asset | null, ref: ReferenceSettings | null, label: string): void {
  let before: ReferenceSettings | undefined;
  let removed: { asset: Asset; index: number } | null = null;
  docStore.execute(
    mutate(
      label,
      { ids: [SETTINGS_ID, ...(asset ? [asset.id] : [])], structural: true },
      (doc) => {
        before = doc.settings.reference as ReferenceSettings | undefined;
        const old = before ? doc.assets.findIndex((a) => a.id === before!.asset) : -1;
        removed = old >= 0 ? { asset: doc.assets[old], index: old } : null;
        if (removed) doc.assets.splice(old, 1);
        if (asset) doc.assets.push(asset);
        if (ref) doc.settings.reference = ref;
        else delete doc.settings.reference;
      },
      (doc) => {
        if (asset) doc.assets.splice(doc.assets.findIndex((a) => a.id === asset.id), 1);
        if (removed) doc.assets.splice(removed.index, 0, removed.asset);
        if (before) doc.settings.reference = before;
        else delete doc.settings.reference;
      },
    ),
  );
}

// ---------------------------------------------------------------------------- media cache (editor only)

let media: { assetId: string; el: HTMLImageElement | HTMLVideoElement; ready: boolean } | null = null;

/** The reference element for the current document, created lazily; null when there is none. */
export function referenceMedia(doc: PDDocument): { el: HTMLImageElement | HTMLVideoElement; ready: boolean; video: boolean } | null {
  const ref = referenceOf(doc);
  const asset = ref ? doc.assets.find((a) => a.id === ref.asset) : undefined;
  if (!ref || !asset?.dataUrl) {
    media = null;
    return null;
  }
  if (!media || media.assetId !== asset.id) {
    if (isVideo(asset)) {
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.playsInline = true;
      const m = { assetId: asset.id, el: v, ready: false };
      v.addEventListener('loadeddata', () => ((m.ready = true), requestRender()));
      v.addEventListener('seeked', () => requestRender());
      v.src = asset.dataUrl;
      media = m;
    } else {
      const img = new Image();
      const m = { assetId: asset.id, el: img, ready: false };
      img.onload = () => ((m.ready = true), requestRender());
      img.src = asset.dataUrl;
      media = m;
    }
  }
  return { el: media.el, ready: media.ready, video: media.el instanceof HTMLVideoElement };
}

/** Seek a video reference to the frame (seconds = frame / fps + offset). */
export function syncReferenceVideo(v: HTMLVideoElement, frame: number, fps: number, offset: number): void {
  const t = Math.max(0, frame / Math.max(1, fps) + offset);
  const dur = Number.isFinite(v.duration) ? v.duration : t;
  const target = Math.min(t, Math.max(0, dur - 1e-3));
  if (Math.abs(v.currentTime - target) > 0.5 / Math.max(1, fps) && !v.seeking) v.currentTime = target;
}
