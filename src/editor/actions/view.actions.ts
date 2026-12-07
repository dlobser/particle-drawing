/** View menu: zoom, rotate, flip and reset the view (never the camera); hide panels; playback. */
import { setProperty, SETTINGS_ID } from '../../core';
import { readParam } from '../../core/properties/resolve';
import { identityView, rotateViewAt, zoomViewAt } from '../../engine/camera';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine } from '../state/session';
import { registerActions } from './registry';

function centre(): [number, number, { frameW: number; frameH: number; canvasW: number; canvasH: number }] {
  const lf = getEngine()?.lastFrame;
  const size = lf?.size ?? { frameW: 1920, frameH: 1080, canvasW: 1920, canvasH: 1080 };
  return [size.canvasW / 2, size.canvasH / 2, size];
}

const zoom = (f: number) => {
  const [x, y, s] = centre();
  useEditor.getState().setView((v) => zoomViewAt(v, f, x, y, s));
};
const rotate = (deg: number) => {
  const [x, y, s] = centre();
  useEditor.getState().setView((v) => rotateViewAt(v, (deg * Math.PI) / 180, x, y, s));
};

/** Draft viewport on / off: Always (draft) <-> While interacting. */
const toggleDraft = () => {
  const cur = readParam(docStore.doc.settings as unknown as Record<string, unknown>, 'settings', 'render.fastWhen');
  const next = cur === 'always' ? 'interacting' : 'always';
  docStore.execute(setProperty(SETTINGS_ID, 'render.fastWhen', next));
  useEditor.setState({ message: next === 'always' ? 'Draft viewport on: fewer dots all the time (renders are not affected)' : 'Draft viewport off: fewer dots only while interacting' });
};

registerActions([
  { id: 'view.draft', label: 'Draft viewport (fewer dots)', menu: 'View', group: 'quality', order: 6.5, shortcut: 'Alt+Q', run: toggleDraft },
  { id: 'view.zoomIn', label: 'Zoom in', menu: 'View', group: 'zoom', order: 1, shortcut: '=', run: () => zoom(1.25) },
  { id: 'view.zoomIn2', label: 'Zoom in', shortcut: '+', run: () => zoom(1.25) },
  { id: 'view.zoomOut', label: 'Zoom out', menu: 'View', group: 'zoom', order: 2, shortcut: '-', run: () => zoom(0.8) },
  { id: 'view.rotL', label: 'Rotate view left 15°', menu: 'View', group: 'rot', order: 3, shortcut: 'Ctrl+[', run: () => rotate(15) },
  { id: 'view.rotR', label: 'Rotate view right 15°', menu: 'View', group: 'rot', order: 4, shortcut: 'Ctrl+]', run: () => rotate(-15) },
  { id: 'view.flip', label: 'Flip view horizontally', menu: 'View', group: 'rot', order: 5, shortcut: 'Shift+H', run: () => useEditor.getState().setView((v) => ({ ...v, flip: !v.flip, panX: -v.panX })) },
  { id: 'view.reset', label: 'Reset view', menu: 'View', group: 'reset', order: 6, shortcut: 'Ctrl+0', run: () => useEditor.getState().setView(identityView()) },
  { id: 'view.panels', label: 'Hide / show panels', menu: 'View', group: 'ui', order: 7, shortcut: 'Tab', run: () => useEditor.setState((s) => ({ panelsHidden: !s.panelsHidden })) },
  { id: 'view.play', label: 'Play / pause', menu: 'View', group: 'time', order: 8, shortcut: 'Space', run: () => useEditor.setState((s) => ({ playing: !s.playing })) },
  { id: 'view.play2', label: 'Play / pause', shortcut: 'Alt+P', run: () => useEditor.setState((s) => ({ playing: !s.playing })) },
  { id: 'view.nextFrame', label: 'Next frame', menu: 'View', group: 'time', order: 9, shortcut: '.', run: () => useEditor.setState((s) => ({ frame: s.frame + 1 })) },
  { id: 'view.prevFrame', label: 'Previous frame', menu: 'View', group: 'time', order: 10, shortcut: ',', run: () => useEditor.setState((s) => ({ frame: Math.max(0, s.frame - 1) })) },
]);
