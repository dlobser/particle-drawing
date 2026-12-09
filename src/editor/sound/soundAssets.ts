/**
 * Sounds for sound styles: pick a file and add it to doc.assets (inline data URL, kept as is) without
 * creating a timeline audio track, optionally assigning it to a style field in the same undo step.
 * Decoding goes through the shared decoder (frames/audio.ts decodeAsset), which registers the
 * samples with core so the stroke sound mixdown can play them.
 */
import { addItem, newId, setProperty, type Asset, type Id } from '../../core';
import { decodeAsset } from '../frames/audio';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';

const ACCEPT = 'audio/*,.wav,.mp3,.ogg,.oga,.flac,.m4a';

/** Ask for a sound file (resolves null when cancelled). Call from a click / change handler. */
export function pickSoundFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPT;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** A sound asset from a file (not yet in the document). */
export async function soundAssetFromFile(file: File): Promise<Asset> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  return { id: newId('snd'), name: file.name, mime: file.type || 'audio/mpeg', dataUrl };
}

/**
 * Pick a sound file, add it as an asset and (when `assign` is given) set `assign.path` on
 * `assign.target` to its id: one undo step. Resolves with the new asset id, or null.
 */
export async function importSoundAsset(assign?: { target: Id; path: string; also?: Record<string, unknown> }): Promise<Id | null> {
  const file = await pickSoundFile();
  if (!file) return null;
  let asset: Asset;
  try {
    asset = await soundAssetFromFile(file);
  } catch (e) {
    useEditor.setState({ message: `Could not read ${file.name}: ${String(e)}` });
    return null;
  }
  const buf = await decodeAsset(asset);
  docStore.beginGesture('Import sound');
  try {
    docStore.execute(addItem('assets', asset, undefined, 'Import sound'));
    if (assign) {
      for (const [path, v] of Object.entries(assign.also ?? {})) docStore.execute(setProperty(assign.target, path, v));
      docStore.execute(setProperty(assign.target, assign.path, asset.id, 'Choose sound'));
    }
  } finally {
    docStore.endGesture();
  }
  useEditor.setState({ message: buf ? `Imported sound ${file.name}` : `Imported ${file.name}, but it could not be decoded (it will be silent).` });
  return asset.id;
}

/** Start decoding a sound asset (no-op when missing or already decoded). */
export function prepareSoundAsset(asset: Asset | undefined): void {
  if (asset) void decodeAsset(asset);
}
