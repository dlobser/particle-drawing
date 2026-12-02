/**
 * Help > Download all help / Copy all help: the prebuilt one-file export
 * (docs/help/dist/particle-drawing-help.md, made by `npm run help:build`) saved with the File System
 * Access save picker, or downloaded where the picker is missing (like the app's other exports).
 */
import { downloadBlob } from '../../io/render/sinks';
import { HELP_BUNDLE_NAME, loadBundle } from './docs';

/** Repository folder that holds the built help files. */
export const HELP_DIST_FOLDER = 'docs/help/dist/';

type SavePicker = (o: object) => Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }>; name: string }>;

export async function downloadHelp(): Promise<string> {
  const text = await loadBundle();
  const blob = new Blob([text], { type: 'text/markdown' });
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (picker) {
    let handle;
    try {
      handle = await picker({ id: 'pd-help', suggestedName: HELP_BUNDLE_NAME, types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }] });
    } catch {
      return 'Download cancelled';
    }
    const w = await handle.createWritable();
    await w.write(blob);
    await w.close();
    return `Saved ${handle.name} (${sizeText(text)})`;
  }
  downloadBlob(blob, HELP_BUNDLE_NAME);
  return `Downloaded ${HELP_BUNDLE_NAME} (${sizeText(text)})`;
}

export async function copyHelpToClipboard(): Promise<string> {
  const text = await loadBundle();
  await navigator.clipboard.writeText(text);
  return `Copied all help to the clipboard (${sizeText(text)})`;
}

export function sizeText(text: string): string {
  return `${Math.round(text.length / 1024)} KB, about ${Math.round(text.length / 4000)}k tokens`;
}
