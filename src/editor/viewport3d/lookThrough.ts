/**
 * Look through (editor view state): which camera each pane shows, independent of the timeline.
 * Changing it never edits the document and is not undoable; only "cut to this camera here" and "use
 * this camera for the whole shot" are document edits (one undo step each, sceneCommands).
 * Pure resolution rules: engine/scene/cameras.ts (resolveLook, cycleLook, wholeShotCuts).
 */
import { setProperty, SETTINGS_ID, type Id } from '../../core';
import { cycleLook, lookAtCamera, quickView, wholeShotCuts, type LookThrough, type QuickView } from '../../engine/scene/cameras';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { paneLook } from './paneControl';
import { currentScene } from './sceneCache';
import { setCameraCut } from './sceneCommands';
import { useView3d, visiblePanes, type PaneId } from './view3dStore';

/** Pane shortcuts act on: the pane under the cursor (last entered), if it is visible. */
export function targetPane(): PaneId {
  const s = useView3d.getState();
  const vis = visiblePanes(s);
  return vis.includes(s.activePane) ? s.activePane : vis[0];
}

export function setLook(pane: PaneId, look: LookThrough): void {
  useView3d.setState((s) => (s.look[pane] === look ? s : { look: { ...s.look, [pane]: look } }));
  requestRender();
}

export const cameraIds = (): Id[] => docStore.doc.nodes.filter((n) => n.type === 'camera').map((n) => n.id);

export function lookThroughCamera(id: Id, pane: PaneId = targetPane()): void {
  setLook(pane, lookAtCamera(id));
}

/** The work camera from a quick view (orthographic), or plain (perspective). */
export function lookThroughWork(pane: PaneId, q?: QuickView): void {
  useView3d.setState((s) => ({ work: q ? { ...quickView(s.work, q), projection: 'orthographic' } : { ...s.work, projection: 'perspective' } }));
  setLook(pane, 'work');
}

export function lookNext(dir: 1 | -1, pane: PaneId = targetPane()): void {
  setLook(pane, cycleLook(paneLook(pane, currentScene()), cameraIds(), dir));
}

export function selectedCamera(): Id | null {
  const cams = new Set(cameraIds());
  return useEditor.getState().selection.find((id) => cams.has(id)) ?? null;
}

export function lookThroughSelected(pane: PaneId = targetPane()): boolean {
  const id = selectedCamera();
  if (!id) {
    useEditor.setState({ message: 'Select a camera first (outliner or viewport)' });
    return false;
  }
  lookThroughCamera(id, pane);
  return true;
}

export function backToShot(pane: PaneId = targetPane()): void {
  setLook(pane, 'shot');
}

/** Camera a pane looks through right now when it is a render camera, else null. */
export function lookedCamera(pane: PaneId): Id | null {
  const r = paneLook(pane, currentScene());
  return r.kind === 'camera' && r.id ? r.id : null;
}

/** Cut to the pane's camera at the current frame (document edit), then the pane follows the shot again. */
export function cutToLookHere(pane: PaneId = targetPane()): void {
  const id = lookedCamera(pane);
  if (!id) return;
  setCameraCut(useEditor.getState().frame, id);
  backToShot(pane);
}

/** Replace every cut with one cut to the pane's camera at the first frame (one undo step). */
export function applyLookToWholeShot(pane: PaneId = targetPane()): void {
  const id = lookedCamera(pane);
  if (!id) return;
  docStore.execute(setProperty(SETTINGS_ID, 'cameraCuts', wholeShotCuts(id, 0), 'Use camera for the whole shot'));
  backToShot(pane);
}
