/** Render menu: bake particles to an image (spec "Baking particles to an image"). Options in the Quality panel. */
import { readBakes } from '../../engine/bakeimage/records';
import { bake, rebake, unbake } from '../bake/bakeCommands';
import { useEditor } from '../state/editorStore';
import { registerActions } from './registry';

registerActions([
  {
    id: 'bake.selection', label: 'Bake selection to image', menu: 'Render', group: 'bake', order: 20,
    enabled: () => useEditor.getState().selection.length > 0,
    run: () => void bake({ scope: 'selection', kind: 'view', resolution: 1, range: false }),
  },
  { id: 'bake.drawing', label: 'Bake drawing to image', menu: 'Render', group: 'bake', order: 21, run: () => void bake({ scope: 'drawing', kind: 'view', resolution: 1, range: false }) },
  { id: 'bake.layer', label: 'Bake layer to image', menu: 'Render', group: 'bake', order: 22, run: () => void bake({ scope: 'layer', kind: 'view', resolution: 1, range: false }) },
  { id: 'bake.surface', label: 'Bake drawing to surface card', menu: 'Render', group: 'bake', order: 23, run: () => void bake({ scope: 'drawing', kind: 'surface', resolution: 1, range: false }) },
  { id: 'bake.rerender', label: 'Re-render bakes', menu: 'Render', group: 'bake', order: 24, enabled: (c) => readBakes(c.store.doc).length > 0, run: () => rebake() },
  { id: 'bake.unbake', label: 'Unbake all', menu: 'Render', group: 'bake', order: 25, enabled: (c) => readBakes(c.store.doc).length > 0, run: () => void unbake() },
]);
