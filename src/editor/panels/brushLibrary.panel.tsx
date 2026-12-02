/** Brush Library panel (next to Brush): saved brushes = brush settings + their Look, kept in IndexedDB and a library folder. */
import { BrushLibraryPanel } from '../brushlib/LibraryView';
import { registerPanel } from './registry';

registerPanel({ id: 'brushLibrary', title: 'Brush Library', area: 'right', order: 11, component: BrushLibraryPanel, workspaces: ['draw', 'edit'] });
