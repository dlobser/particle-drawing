/** File menu: new, open (any registered importer), save and export (any registered exporter). */
import { createDocument } from '../../core';
import { formatForFile, ioFormats } from '../../io';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

registerActions([
  {
    id: 'file.new',
    label: 'New',
    menu: 'File',
    group: 'doc',
    order: 1,
    shortcut: 'Ctrl+Alt+N',
    run() {
      if (docStore.doc.strokes.length && !confirm('Start a new drawing? Unsaved changes are lost (the autosave is replaced).')) return;
      docStore.replaceDocument(createDocument());
    },
  },
  {
    id: 'file.open',
    label: 'Open…',
    menu: 'File',
    group: 'doc',
    order: 2,
    shortcut: 'Ctrl+O',
    async run() {
      const exts = ioFormats.all().filter((f) => f.importDocument).flatMap((f) => f.extensions);
      const file = await pickFile(exts.join(','));
      if (!file) return;
      const fmt = formatForFile(file.name);
      if (!fmt?.importDocument) throw new Error(`No importer for ${file.name}`);
      docStore.replaceDocument(await fmt.importDocument(file, file.name));
      useEditor.setState({ message: `Opened ${file.name}` });
    },
  },
  {
    id: 'file.save',
    label: 'Save (download .pdraw.json)',
    menu: 'File',
    group: 'save',
    order: 3,
    shortcut: 'Ctrl+S',
    async run() {
      const fmt = ioFormats.require('pdraw-json');
      download(await fmt.exportDocument!(docStore.doc), fmt.fileName?.(docStore.doc) ?? 'drawing.pdraw.json');
      useEditor.setState({ message: 'Saved' });
    },
  },
]);

// One Export item per registered exporter (other than the native format).
for (const f of ioFormats.all()) {
  if (!f.exportDocument || f.id === 'pdraw-json') continue;
  registerActions([
    {
      id: `file.export.${f.id}`,
      label: `Export ${f.label}…`,
      menu: 'File',
      group: 'export',
      order: 10 + (f.order ?? 0),
      async run() {
        download(await f.exportDocument!(docStore.doc), f.fileName?.(docStore.doc) ?? `export${f.extensions[0] ?? ''}`);
      },
    },
  ]);
}
