/** File > Import model (glTF / GLB / OBJ as a mesh surface) and mesh commands. */
import { installMeshSession } from '../mesh/meshSession';
import { pickAndImportModel } from '../mesh/importModel';
import { panelMesh } from '../mesh/MeshPanel';
import { rebindStrokes } from '../mesh/rebind';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

installMeshSession();

registerActions([
  { id: 'mesh.import', label: 'Import model (glTF, GLB, OBJ)…', menu: 'File', group: 'import', order: 40, run: () => pickAndImportModel() },
  {
    id: 'mesh.rebind', label: 'Rebind selected strokes to mesh at this frame', menu: 'Stroke', group: 'surface', order: 90,
    enabled: () => {
      const n = panelMesh();
      return !!n && useEditor.getState().selection.some((id) => docStore.doc.strokes.some((s) => s.id === id && s.surface === n.id));
    },
    run: () => {
      const n = panelMesh();
      if (n) rebindStrokes(n.id, useEditor.getState().selection, useEditor.getState().frame);
    },
  },
]);
