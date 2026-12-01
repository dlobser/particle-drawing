/**
 * Pick a point in the render viewport with the mouse (Animate On "distance from point"): the next
 * click on the viewport is cast onto the active surface and returned in world space; Escape cancels.
 * The click is swallowed so no tool sees it.
 */
import type { Vec3 } from '../../core';
import { currentScene } from '../viewport3d/sceneCache';
import { hitActiveSurface, paneFrameView } from '../viewport3d/paneControl';

export function pickViewportPoint(): Promise<Vec3 | null> {
  return new Promise((resolve) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pd-viewport .pd-canvas');
    if (!canvas) return resolve(null);
    const done = (v: Vec3 | null) => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      document.body.style.cursor = '';
      resolve(v);
    };
    const down = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      e.preventDefault();
      e.stopPropagation();
      const px = ((e.clientX - r.left) * canvas.width) / Math.max(1, r.width);
      const py = ((e.clientY - r.top) * canvas.height) / Math.max(1, r.height);
      const scene = currentScene();
      const hit = hitActiveSurface(paneFrameView('render', scene, canvas.width, canvas.height), scene, px, py);
      done(hit ? (hit.world as Vec3) : null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      done(null);
    };
    document.body.style.cursor = 'crosshair';
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
  });
}
