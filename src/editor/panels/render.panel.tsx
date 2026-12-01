/** Render workspace: render settings + queue, and export/import. Code in src/editor/render/. */
import { ExportPanel } from '../render/ExportPanel';
import { RenderPanel } from '../render/RenderPanel';
import { registerPanel } from './registry';

registerPanel({ id: 'render', title: 'Render', area: 'right', order: 5, component: RenderPanel, workspaces: ['render'] });
registerPanel({ id: 'export', title: 'Export', area: 'right', order: 6, component: ExportPanel, workspaces: ['render'] });
