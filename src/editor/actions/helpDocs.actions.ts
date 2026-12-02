/** Help menu: the Help window (F1 / ?), the one-file help export for an AI assistant, and where the built help files are. */
import { openHelp } from '../help/state';
import { useEditor } from '../state/editorStore';
import { registerActions } from './registry';

const say = (message: string) => useEditor.setState({ message });

registerActions([
  { id: 'help.open', label: 'Help', menu: 'Help', group: 'docs', order: 0.1, shortcut: 'F1', run: () => openHelp() },
  { id: 'help.open2', label: 'Help', shortcut: '?', run: () => openHelp() },
  {
    id: 'help.download',
    label: 'Download all help (one file for an AI assistant)',
    menu: 'Help',
    group: 'docs',
    order: 0.2,
    run: async () => say(await (await import('../help/exportHelp')).downloadHelp()),
  },
  {
    id: 'help.copy',
    label: 'Copy all help to clipboard',
    menu: 'Help',
    group: 'docs',
    order: 0.3,
    run: async () => say(await (await import('../help/exportHelp')).copyHelpToClipboard()),
  },
  {
    id: 'help.folder',
    label: 'Open help folder location',
    menu: 'Help',
    group: 'docs',
    order: 0.4,
    run: () => {
      const text =
        'The built help files are in the repository folder docs/help/dist/ :\n' +
        '  particle-drawing-help.md  (all help in one Markdown file, for an AI assistant)\n' +
        '  particle-drawing-help.txt (the same as plain text)\n' +
        '  llms.txt                  (short index)\n' +
        'The source pages are in docs/help/. Rebuild with: npm run help:build';
      say('Help files: docs/help/dist/ (in the repository)');
      alert(text);
    },
  },
]);
