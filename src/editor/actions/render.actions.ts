/** Render menu: render with the Render panel settings, playblast, exports and imports. */
import { useEditor } from '../state/editorStore';
import { enqueue, playblast, useRenderQueue } from '../render/renderQueue';
import { exportPolylines, exportPreset, exportSvgAtFrame, exportUsd, importPreset, importSvgPaths } from '../render/exports';
import { registerActions } from './registry';

registerActions([
  { id: 'render.workspace', label: 'Render settings…', menu: 'Render', group: 'render', order: 1, run: () => useEditor.getState().setWorkspace('render') },
  {
    id: 'render.sequence',
    label: 'Render sequence',
    menu: 'Render',
    group: 'render',
    order: 2,
    async run() {
      await enqueue(useRenderQueue.getState().settings);
      useEditor.getState().setWorkspace('render');
    },
  },
  {
    id: 'render.still',
    label: 'Render current frame',
    menu: 'Render',
    group: 'render',
    order: 3,
    async run() {
      await enqueue({ ...useRenderQueue.getState().settings, range: 'current', output: 'frames' });
    },
  },
  { id: 'render.playblast', label: 'Playblast (quick MP4)', menu: 'Render', group: 'render', order: 4, run: () => void playblast() },
  { id: 'render.svg', label: 'Export SVG of this frame', menu: 'Render', group: 'export', order: 10, run: () => exportSvgAtFrame() },
  { id: 'render.svgImport', label: 'Import SVG paths onto the surface…', menu: 'Render', group: 'export', order: 11, run: () => importSvgPaths() },
  { id: 'render.polylines', label: 'Export baked polylines (JSON, all frames)', menu: 'Render', group: 'export', order: 12, run: () => exportPolylines(true, false) },
  { id: 'render.usd', label: 'Export USD (.usda)', menu: 'Render', group: 'export', order: 13, run: () => exportUsd() },
  { id: 'render.lookPreset', label: 'Export Look preset', menu: 'Render', group: 'presets', order: 20, run: () => exportPreset('look') },
  { id: 'render.brushPreset', label: 'Export brush preset', menu: 'Render', group: 'presets', order: 21, run: () => exportPreset('brush') },
  { id: 'render.importPreset', label: 'Import preset…', menu: 'Render', group: 'presets', order: 22, run: () => importPreset() },
]);
