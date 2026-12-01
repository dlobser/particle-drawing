/**
 * Render camera auto relock (spec "cameras"): once unlocked, the padlock closes again after
 * `autoRelockSeconds` (default 30) without edits to the render camera, so the shot cannot drift by
 * accident. Preference `autoRelock` in useView3d (Cameras panel).
 */
import { docStore } from '../state/session';
import { useEditor } from '../state/editorStore';
import { renderCameraNode } from './paneControl';
import { currentScene } from './sceneCache';
import { useView3d } from './view3dStore';

let lastActivity = Date.now();

/** Pure rule (tested): should the padlock close now? */
export function shouldRelock(s: { unlocked: boolean; enabled: boolean; seconds: number }, idleMs: number): boolean {
  return s.unlocked && s.enabled && idleMs >= Math.max(5, s.seconds) * 1000;
}

let wasUnlocked = false;
useView3d.subscribe((s) => {
  if (s.renderCamUnlocked && !wasUnlocked) lastActivity = Date.now();
  wasUnlocked = s.renderCamUnlocked;
});

docStore.subscribe((c) => {
  if (!useView3d.getState().renderCamUnlocked) return;
  const cam = renderCameraNode(currentScene());
  if (cam && c.ids.has(cam.id)) lastActivity = Date.now();
});

if (typeof window !== 'undefined') {
  window.setInterval(() => {
    const v = useView3d.getState();
    // a drag in progress (gesture open) counts as activity
    if (docStore.history.inGesture) lastActivity = Date.now();
    if (shouldRelock({ unlocked: v.renderCamUnlocked, enabled: v.autoRelock, seconds: v.autoRelockSeconds }, Date.now() - lastActivity)) {
      useView3d.setState({ renderCamUnlocked: false });
      useEditor.setState({ message: 'Render camera relocked (no camera edits for a while)' });
    }
  }, 1000);
}
