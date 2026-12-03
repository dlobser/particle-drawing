/** File menu: new, open (any registered importer), save and export (any registered exporter). */
import { createStartDocument } from '../../io/brushlib/startDocument';
import { formatForFile, ioFormats } from '../../io';
import { hasFileSystemAccess, openFolder, openWithPicker, resetLocation, setDownloadLocation } from '../../io/projectFiles';
import { saveWithPreview } from '../render/exports';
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
      docStore.replaceDocument(createStartDocument());
      // keep drawing with the brush in hand: if the new project has its Look, make it the Look for new strokes
      const mine = docStore.doc.looks.find((l) => l.name === useEditor.getState().brush.name);
      if (mine) useEditor.setState({ activeLookId: mine.id });
      resetLocation();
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
      // File System Access picker (keeps a handle so Save writes back), else a plain upload
      if (hasFileSystemAccess()) {
        const r = await openWithPicker();
        if (r) {
          docStore.replaceDocument(r.doc);
          useEditor.setState({ message: `Opened ${r.name}` });
        }
        return;
      }
      const exts = ioFormats.all().filter((f) => f.importDocument).flatMap((f) => f.extensions);
      const file = await pickFile(exts.join(','));
      if (!file) return;
      const fmt = formatForFile(file.name);
      if (!fmt?.importDocument) throw new Error(`No importer for ${file.name}`);
      docStore.replaceDocument(await fmt.importDocument(file, file.name));
      if (fmt.id === 'pdraw' || fmt.id === 'pdraw-json') setDownloadLocation(file.name);
      else resetLocation();
      useEditor.setState({ message: `Opened ${file.name}` });
    },
  },
  {
    id: 'file.openFolder',
    label: 'Open project folder…',
    menu: 'File',
    group: 'doc',
    order: 3,
    enabled: () => hasFileSystemAccess(),
    async run() {
      const r = await openFolder();
      if (!r) return;
      docStore.replaceDocument(r.doc);
      useEditor.setState({ message: `Opened folder ${r.name}` });
    },
  },
  {
    id: 'file.save',
    label: 'Save',
    menu: 'File',
    group: 'save',
    order: 3,
    shortcut: 'Ctrl+S',
    run: async () => {
      await saveWithPreview('save');
    },
  },
  {
    id: 'file.saveAs',
    label: 'Save As… (.pdraw package or .pdraw.json)',
    menu: 'File',
    group: 'save',
    order: 4,
    shortcut: 'Ctrl+Shift+S',
    run: async () => {
      await saveWithPreview('saveAs');
    },
  },
  {
    id: 'file.saveVersion',
    label: 'Save As New Version (_v002)',
    menu: 'File',
    group: 'save',
    order: 5,
    shortcut: 'Ctrl+Alt+S',
    run: async () => {
      await saveWithPreview('version');
    },
  },
  {
    id: 'file.saveFolder',
    label: 'Save to project folder…',
    menu: 'File',
    group: 'save',
    order: 6,
    enabled: () => hasFileSystemAccess(),
    run: async () => {
      await saveWithPreview('folder');
    },
  },
]);

// One Export item per registered exporter (other than the native format).
for (const f of ioFormats.all()) {
  if (!f.exportDocument || f.id === 'pdraw-json' || f.id === 'pdraw') continue;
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
