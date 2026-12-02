/** Whole-library export / import as a .zip of `.pdbrush` files (stored, no compression needed for JSON + PNG data URLs). */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { presetFileName, presetFromAny, serialisePreset, type BrushPreset } from './format';
import { isPresetFileName } from './library';

export function libraryToZip(presets: readonly BrushPreset[]): Uint8Array {
  const files: Zippable = {};
  for (const p of presets) files[`brushes/${presetFileName(p)}`] = [strToU8(serialisePreset(p)), { level: 6 }];
  return zipSync(files);
}

export function presetsFromZip(bytes: Uint8Array, fallbackBrush: Record<string, unknown> = {}): { presets: BrushPreset[]; errors: string[] } {
  const out: BrushPreset[] = [];
  const errors: string[] = [];
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    const name = path.split('/').pop() ?? path;
    if (!isPresetFileName(name)) continue;
    try {
      out.push(presetFromAny(strFromU8(data), fallbackBrush, name));
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
    }
  }
  return { presets: out, errors };
}
