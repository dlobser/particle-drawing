/**
 * Editor side of mesh surfaces, installed once on import (mesh.panel.tsx / mesh.actions.ts import it):
 *  - loads every referenced model when the document changes (engine/scene/mesh/store syncMeshes) and
 *    re-bakes the strokes on a mesh when it becomes ready;
 *  - keeps the pen-hit pose at the viewport frame (meshEdit.frame / fps);
 *  - brush hook: resets the silhouette depth per stroke and, on a deforming mesh, stores the new stroke
 *    in rest-pose space (rebind.ts) so it follows the mesh at every frame;
 *  - "drop to the surface behind" resolver for the silhouette setting;
 *  - drag-and-drop of model files onto the viewport.
 */
import type { Id, SceneNode, Stroke } from '../../core';
import { intersectSurface, type SurfaceParams } from '../../engine/scene/surfaces';
import { m4inv, transformDir, transformPoint, transformNormal, type M4 } from '../../engine/scene/xform';
import { isMeshNode, meshEdit, meshRuntime, onMeshesChanged, resetMeshSilhouette, syncMeshes, meshKeyOf } from '../../engine/scene/mesh/store';
import { meshDrawListeners } from '../../engine/meshdraw/meshDraw';
import { registerBrushHook } from '../drawing/brushHooks';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine, requestRender } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import { useMeshPrefs } from './meshPrefs';
import { strokeToRest, meshDeformsAt } from './rebind';
import { importModelFromFiles, isModelFileName } from './importModel';

let installed = false;

function strokesOnMesh(key: string): Id[] {
  const d = docStore.doc;
  const nodes = new Set(d.nodes.filter((n) => isMeshNode(n) && meshKeyOf(n) === key).map((n) => n.id));
  return d.strokes.filter((s) => nodes.has(s.surface)).map((s) => s.id);
}

function syncEditFrame() {
  const st = useEditor.getState();
  meshEdit.frame = st.frame;
  meshEdit.fps = docStore.doc.settings.fps;
  meshEdit.silhouette = useMeshPrefs.getState().silhouette;
}

/** Nearest hit on any other visible surface along a ray given in mesh-local space (silhouette "behind"). */
function behindResolver(nodeId: string, origin: number[], dir: number[]): { point: number[]; normal: number[] } | null {
  const scene = currentScene();
  const W = scene.worldMatrices.get(nodeId) as M4 | undefined;
  if (!W) return null;
  const wo = transformPoint(W, origin), wd = transformDir(W, dir);
  let best: { point: number[]; normal: number[]; dist: number } | null = null;
  for (const n of scene.nodes.values()) {
    if (n.type !== 'surface' || n.id === nodeId || n.visible === false) continue;
    const w = scene.worldMatrices.get(n.id);
    if (!w) continue;
    const hit = intersectSurface(n as unknown as SurfaceParams, w, { origin: wo, dir: wd }, false);
    if (!hit) continue;
    const dist = Math.hypot(hit.world[0] - wo[0], hit.world[1] - wo[1], hit.world[2] - wo[2]);
    if (!best || dist < best.dist) best = { point: hit.world, normal: hit.worldNormal, dist };
  }
  if (!best) return null;
  const inv = m4inv(W);
  return { point: transformPoint(inv, best.point), normal: transformNormal(W as unknown as M4, best.normal) };
}

export function installMeshSession(): void {
  if (installed) return;
  installed = true;
  void syncMeshes(docStore.doc);
  docStore.subscribe(() => void syncMeshes(docStore.doc));
  onMeshesChanged((key) => {
    const ids = strokesOnMesh(key);
    getEngine()?.invalidate(ids.length ? ids : 'all', true);
    requestRender();
    useEditor.setState((s) => ({ revision: s.revision })); // panels re-read the stats
    useMeshPrefs.setState((s) => ({ loads: s.loads + 1 }));
  });
  meshDrawListeners.add(() => requestRender());
  syncEditFrame();
  useEditor.subscribe(syncEditFrame);
  useMeshPrefs.subscribe(syncEditFrame);
  meshEdit.behind = behindResolver;

  registerBrushHook({
    id: 'meshSurface',
    begin() {
      syncEditFrame();
      resetMeshSilhouette();
    },
    finish(stroke: Stroke) {
      const node = docStore.doc.nodes.find((n) => n.id === stroke.surface) as SceneNode | undefined;
      if (!isMeshNode(node) || !meshRuntime(node)) return;
      const frame = useEditor.getState().frame;
      if (!meshDeformsAt(node, frame)) return;
      // drawn on the pose at this frame: store it in rest-pose space (it follows the mesh from here)
      Object.assign(stroke, strokeToRest(stroke, node, frame));
    },
  });

  if (import.meta.env.DEV && typeof window !== 'undefined') {
    // console / automated checks: the app's own module instances
    void Promise.all([import('./importModel'), import('./rebind'), import('../../engine/scene/mesh/store'), import('../../engine/scene/mesh/testAssets')]).then(([importModel, rebind, store, testAssets]) => {
      (window as unknown as Record<string, unknown>).__pdMesh = { importModel, rebind, store, testAssets, prefs: useMeshPrefs };
    });
  }

  if (typeof window !== 'undefined') {
    const overViewport = (e: DragEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t?.closest?.('.pd-viewport');
    };
    const hasModel = (e: DragEvent) => [...(e.dataTransfer?.items ?? [])].some((i) => i.kind === 'file') && overViewport(e);
    window.addEventListener('dragover', (e) => {
      if (!hasModel(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('drop', (e) => {
      if (!overViewport(e)) return;
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.some((f) => isModelFileName(f.name))) return;
      e.preventDefault();
      void importModelFromFiles(files);
    });
  }
}
