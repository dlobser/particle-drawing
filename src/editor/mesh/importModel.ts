/**
 * File > Import model and drag-drop: read the file(s) (io/gltf.io.ts), add the original as a project
 * asset and a mesh surface node (one undo step), make it the active surface. The model is recentred and
 * scaled so it is about half the frame height tall (node `mesh.center` / `mesh.unitScale`; the node's
 * own transform stays identity for the gizmo).
 */
import { addItem, createNode, type Id, type SceneNode } from '../../core';
import { meshSurfaceFields } from '../../core/nodes/meshSurface.node';
import { boundsOf, evaluatePose } from '../../engine/scene/mesh/pose';
import { loadMesh } from '../../engine/scene/mesh/store';
import { readModelFiles, isModelFileName as isModelName, type NamedBytes } from '../../io/gltf.io';
import { MODEL_ACCEPT } from '../../io/obj.io';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { useView3d } from '../viewport3d/view3dStore';

export const isModelFileName = isModelName;

export interface ImportResult {
  nodeId: Id;
  warnings: string[];
}

/** Import from already-read bytes (also used by tests / the console). */
export function importModelBytes(files: NamedBytes[]): ImportResult {
  const { asset, model, name } = readModelFiles(files);
  const raw = evaluatePose(model, { center: [0, 0, 0], unitScale: 1, clip: -1, time: 0 });
  const b = boundsOf(raw.positions);
  const center: [number, number, number] = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2) as [number, number, number];
  const extent = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) || 1;
  const target = docStore.doc.settings.height * 0.5;
  const unitScale = Math.round((target / extent) * 1e6) / 1e6;
  const fields = meshSurfaceFields(asset.id, asset.name ?? name, center.map((v) => Math.round(v * 1e6) / 1e6) as [number, number, number], unitScale);
  const node = createNode<SceneNode>('surface', { name, ...fields } as Partial<SceneNode>);
  docStore.beginGesture('Import model');
  try {
    docStore.execute(addItem('assets', asset, undefined, 'Import model'));
    docStore.execute(addItem('nodes', node, undefined, 'Import model'));
  } finally {
    docStore.endGesture();
  }
  void loadMesh(asset, node as never, model);
  useView3d.setState({ activeSurfaceId: node.id });
  useEditor.setState({ selection: [node.id] });
  requestRender();
  return { nodeId: node.id, warnings: model.warnings };
}

function report(msg: string) {
  // the app has no toast system; alert is what other importers use for errors
  if (typeof window !== 'undefined') window.alert(msg);
  else console.warn(msg);
}

/** Import dropped / picked File objects. */
export async function importModelFromFiles(files: File[]): Promise<ImportResult | null> {
  try {
    const named = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    const r = importModelBytes(named);
    if (r.warnings.length) report(`Model imported with notes:\n- ${r.warnings.join('\n- ')}`);
    return r;
  } catch (err) {
    report(`Could not import the model: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** File > Import model: a picker for .glb / .gltf (+ .bin / textures) / .obj (.fbx gets a notice). */
export function pickAndImportModel(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = MODEL_ACCEPT;
  input.onchange = () => {
    const files = [...(input.files ?? [])];
    if (files.length) void importModelFromFiles(files);
  };
  input.click();
}
