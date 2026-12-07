/** Depth effects actions: toggle depth effects / particle focus, save the linear depth image. */
import { setProperty, SETTINGS_ID } from '../../core';
import { readParam } from '../../core/properties/resolve';
import type { DepthImage } from '../../engine/depthfx/depthImage';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine } from '../state/session';
import { registerActions } from './registry';

/** Render the current frame with the depth output and download it as an 8-bit PNG (near = white). */
export async function saveDepthImage(): Promise<void> {
  const engine = getEngine();
  if (!engine) return;
  let img: DepthImage | null = null;
  engine.renderFrame(useEditor.getState().frame, { depthImage: (d) => (img = d) });
  const d = img as DepthImage | null;
  if (!d) return;
  const S = docStore.doc.settings as unknown as Record<string, unknown>;
  let near = Number(readParam(S, 'settings', 'depth.near')), far = Number(readParam(S, 'settings', 'depth.far'));
  if (!(far > near)) {
    near = Infinity;
    far = 0;
    for (const v of d.data) if (Number.isFinite(v)) { near = Math.min(near, v); far = Math.max(far, v); }
    if (!(far > near)) far = near + 1;
  }
  const canvas = document.createElement('canvas');
  canvas.width = d.width;
  canvas.height = d.height;
  const g = canvas.getContext('2d')!;
  const px = g.createImageData(d.width, d.height);
  for (let i = 0; i < d.data.length; i++) {
    const v = d.data[i];
    const k = Number.isFinite(v) ? Math.round(255 * (1 - Math.max(0, Math.min(1, (v - near) / (far - near))))) : 0;
    px.data[i * 4] = px.data[i * 4 + 1] = px.data[i * 4 + 2] = k;
    px.data[i * 4 + 3] = 255;
  }
  g.putImageData(px, 0, 0);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `depth_${String(useEditor.getState().frame).padStart(4, '0')}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const flag = (path: string) => readParam<boolean>(docStore.doc.settings as unknown as Record<string, unknown>, 'settings', path) === true;

registerActions([
  { id: 'depth.toggle', dynamic: 'depth', label: 'Depth effects on / off', menu: 'Render', group: 'depth', order: 40, run: (c) => c.store.execute(setProperty(SETTINGS_ID, 'depth.enabled', !flag('depth.enabled'))) },
  {
    id: 'depth.dof', dynamic: 'depth', label: 'Particle focus on / off', menu: 'Render', group: 'depth', order: 41,
    run: (c) => {
      c.store.beginGesture('Particle focus');
      if (!flag('depth.enabled')) c.store.execute(setProperty(SETTINGS_ID, 'depth.enabled', true));
      c.store.execute(setProperty(SETTINGS_ID, 'depth.dof.enabled', !flag('depth.dof.enabled')));
      c.store.endGesture();
    },
  },
  { id: 'depth.saveImage', dynamic: 'depth', label: 'Save depth image (PNG)', menu: 'Render', group: 'depth', order: 42, run: () => void saveDepthImage() },
]);
