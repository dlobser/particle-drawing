/**
 * 3D scene actions: viewport layouts, framing, quick views, work camera bookmarks, render camera
 * padlock, surfaces, groups, parenting (P / Shift+P keep world position), rigs, bake, gizmo size and
 * axis space. Implementation in src/editor/viewport3d and src/editor/gizmo.
 */
import { orbitFromWorld, quickView, type QuickView } from '../../engine/scene/cameras';
import { AXIS_SPACES } from '../gizmo/Gizmo';
import { useGizmoSettings } from '../gizmo/selectionGizmo';
import { useEditor } from '../state/editorStore';
import { activeSurfaceId, docStore, getEngine, requestRender } from '../state/session';
import { frameRenderView, frameWork, paneCamera, paneLook, workCamera } from '../viewport3d/paneControl';
import { targetPane } from '../viewport3d/lookThrough';
import { ensureLastFrame } from '../viewport3d/panes';
import {
  addRenderCamera, addRig, bakeRig, createGroup, createSurfaceInView, moveStrokesToSurface, projectStrokesOntoSurface, setParent, type RigPreset,
} from '../viewport3d/sceneCommands';
import { currentScene } from '../viewport3d/sceneCache';
import { useView3d, type ViewLayout } from '../viewport3d/view3dStore';
import { registerActions, type ActionDef } from './registry';

const V = 'View';
const S = 'Scene';

const layout = (l: ViewLayout) => {
  useView3d.setState({ layout: l, maximised: null });
  requestRender();
};

function frame(ids: string[] | 'all') {
  const pane = targetPane();
  if (paneLook(pane).kind === 'work') return frameWork(ids);
  // the engine's last frame must be this pane's (its canvas size)
  ensureLastFrame(pane, getEngine());
  const lf = getEngine()?.lastFrame;
  return frameRenderView(ids, lf?.size.canvasW ?? 1920, lf?.size.canvasH ?? 1080, pane);
}

const selectedStrokes = () => {
  const ids = new Set(docStore.doc.strokes.map((s) => s.id));
  return useEditor.getState().selection.filter((id) => ids.has(id));
};
const selectedNodes = () => {
  const ids = new Set(docStore.doc.nodes.map((n) => n.id));
  return useEditor.getState().selection.filter((id) => ids.has(id));
};

const qv = (v: QuickView, label: string, order: number): ActionDef => ({
  id: `view.quick.${v}`, label: `Work camera: ${label}`, menu: V, group: 'w-quick', order,
  run: () => {
    useView3d.setState((s) => ({ work: quickView(s.work, v), layout: s.layout === 'render' ? 'split' : s.layout }));
    requestRender();
  },
});

const rig = (p: RigPreset, label: string, order: number): ActionDef => ({
  id: `scene.rig.${p}`, label, menu: S, group: 's-rig', order, run: () => addRig(p),
});

registerActions([
  { id: 'view.layout.render', label: 'Layout: render camera only', menu: V, group: 'w-layout', order: 40, shortcut: 'Alt+1', run: () => layout('render') },
  { id: 'view.layout.split', label: 'Layout: split render / work', menu: V, group: 'w-layout', order: 41, shortcut: 'Alt+2', run: () => layout('split') },
  { id: 'view.layout.work', label: 'Layout: work camera only', menu: V, group: 'w-layout', order: 42, shortcut: 'Alt+3', run: () => layout('work') },
  {
    id: 'view.layout.dir', label: 'Split: side by side / stacked', menu: V, group: 'w-layout', order: 43,
    run: () => useView3d.setState((s) => ({ splitDir: s.splitDir === 'row' ? 'column' : 'row' })),
  },
  { id: 'view.frameSel', label: 'Frame selection', menu: V, group: 'w-frame', order: 44, shortcut: 'F', run: () => void frame(useEditor.getState().selection) },
  { id: 'view.frameAll', label: 'Frame all', menu: V, group: 'w-frame', order: 45, shortcut: 'Shift+A', run: () => void frame('all') },
  qv('front', 'front', 50), qv('back', 'back', 51), qv('left', 'left', 52), qv('right', 'right', 53), qv('top', 'top', 54), qv('bottom', 'bottom', 55),
  {
    id: 'view.quick.match', label: 'Work camera: match render camera', menu: V, group: 'w-quick', order: 56,
    run: () => {
      const scene = currentScene();
      if (!scene.camera) return;
      const d = (scene.camera.node.focusDistance as number) || 1000;
      useView3d.setState((s) => ({ work: { ...orbitFromWorld(scene.camera!.world, d, s.work), fovY: workCamera().fovY } }));
      requestRender();
    },
  },
  {
    id: 'view.bookmark.add', label: 'Work camera: save bookmark', menu: V, group: 'w-quick', order: 57,
    run: () => useView3d.setState((s) => ({ bookmarks: [...s.bookmarks, { name: `View ${s.bookmarks.length + 1}`, orbit: s.work }] })),
  },
  {
    id: 'view.camLock', label: 'Lock / unlock render camera', menu: V, group: 'w-cam', order: 60, shortcut: 'Ctrl+Shift+L',
    run: () => {
      useView3d.setState((s) => ({ renderCamUnlocked: !s.renderCamUnlocked }));
      requestRender();
    },
  },
  {
    id: 'gizmo.space', label: 'Manipulator: next axis space', menu: V, group: 'w-gizmo', order: 70, shortcut: 'Alt+W',
    run: () => useGizmoSettings.setState((s) => ({ space: AXIS_SPACES[(AXIS_SPACES.indexOf(s.space) + 1) % AXIS_SPACES.length] })),
  },
  { id: 'gizmo.bigger', label: 'Manipulator: bigger', menu: V, group: 'w-gizmo', order: 71, shortcut: 'Ctrl+Shift+=', run: () => useGizmoSettings.setState((s) => ({ sizePx: Math.min(400, s.sizePx * 1.2) })) },
  { id: 'gizmo.smaller', label: 'Manipulator: smaller', menu: V, group: 'w-gizmo', order: 72, shortcut: 'Ctrl+Shift+-', run: () => useGizmoSettings.setState((s) => ({ sizePx: Math.max(30, s.sizePx / 1.2) })) },

  { id: 'scene.plane', label: 'New plane surface', menu: S, group: 's-new', order: 1, run: () => void createSurfaceInView('plane') },
  { id: 'scene.sphere', label: 'New sphere surface', menu: S, group: 's-new', order: 2, run: () => void createSurfaceInView('sphere') },
  { id: 'scene.cylinder', label: 'New cylinder surface', menu: S, group: 's-new', order: 3, run: () => void createSurfaceInView('cylinder') },
  { id: 'scene.group', label: 'New group', menu: S, group: 's-new', order: 4, run: () => void createGroup() },
  { id: 'scene.camera', label: 'New render camera', menu: S, group: 's-new', order: 5, run: () => void addRenderCamera() },
  {
    id: 'scene.groupSel', label: 'Group selected', menu: S, group: 's-parent', order: 10, shortcut: 'Ctrl+G',
    enabled: () => selectedNodes().length > 0,
    run: () => {
      const nodes = selectedNodes();
      const g = createGroup('Group');
      setParent(nodes, g, true);
      useEditor.getState().setSelection([g]);
    },
  },
  {
    id: 'scene.parent', label: 'Parent (last selected is the parent)', menu: S, group: 's-parent', order: 11, shortcut: 'P',
    enabled: () => useEditor.getState().selection.length > 1,
    run: () => {
      const sel = useEditor.getState().selection;
      const parent = sel[sel.length - 1];
      if (!docStore.doc.nodes.some((n) => n.id === parent)) return;
      setParent(sel.slice(0, -1), parent, true);
    },
  },
  { id: 'scene.unparent', label: 'Unparent (keep world position)', menu: S, group: 's-parent', order: 12, shortcut: 'Shift+P', enabled: () => selectedNodes().length > 0, run: () => setParent(selectedNodes(), null, true) },
  {
    id: 'scene.activeSurface', label: 'Make selected surface active', menu: S, group: 's-surf', order: 20,
    enabled: () => selectedNodes().some((id) => docStore.doc.nodes.find((n) => n.id === id)?.type === 'surface'),
    run: () => useView3d.setState({ activeSurfaceId: selectedNodes().find((id) => docStore.doc.nodes.find((n) => n.id === id)?.type === 'surface') ?? null }),
  },
  {
    id: 'scene.moveToSurface', label: 'Move strokes to active surface (keep in place)', menu: S, group: 's-surf', order: 21,
    enabled: () => selectedStrokes().length > 0,
    run: () => {
      const id = activeSurfaceId();
      if (id) moveStrokesToSurface(selectedStrokes(), id);
    },
  },
  {
    id: 'scene.projectNormal', label: 'Project strokes onto active surface (closest point)', menu: S, group: 's-surf', order: 22,
    enabled: () => selectedStrokes().length > 0,
    run: () => {
      const id = activeSurfaceId();
      if (id) projectStrokesOntoSurface(selectedStrokes(), id, 'normal');
    },
  },
  {
    id: 'scene.projectView', label: 'Project strokes onto active surface (along the view)', menu: S, group: 's-surf', order: 23,
    enabled: () => selectedStrokes().length > 0,
    run: () => {
      const id = activeSurfaceId();
      const cam = paneCamera(targetPane(), currentScene());
      if (id && cam) projectStrokesOntoSurface(selectedStrokes(), id, 'view', cam);
    },
  },
  rig('orbit', 'Rig: orbit (render camera)', 30),
  rig('crane', 'Rig: crane', 31),
  rig('dolly', 'Rig: dolly with look-at', 32),
  rig('handheld', 'Rig: handheld noise', 33),
  {
    id: 'scene.bake', label: 'Bake rig to keys (render camera)', menu: S, group: 's-rig', order: 34,
    run: () => {
      const cam = currentScene().camera?.node.id;
      if (cam) bakeRig(cam);
    },
  },
]);
