/**
 * The editor session: the one DocStore, the engine handle, and helpers every tool/panel/action uses.
 * Import from here instead of creating stores.
 */
import { createStartDocument } from '../../io/brushlib/startDocument';
import { DocStore, findHomePlane, findById, drawingAt, type Id, type Look, type PDDocument } from '../../core';
import type { Engine } from '../../engine';
import { useEditor } from './editorStore';
import { useView3d } from '../viewport3d/view3dStore';

// New projects: TVPaint exposure (a first drawing of one frame; empty frames show nothing).
export const docStore = new DocStore(createStartDocument());

// Mirror document revisions into the UI store, and drop selection of deleted objects.
docStore.subscribe((c) => {
  const st = useEditor.getState();
  const patch: Partial<typeof st> = { revision: c.revision };
  if (c.structural) {
    const sel = st.selection.filter((id) => findById(docStore.doc, id));
    if (sel.length !== st.selection.length) patch.selection = sel;
  }
  if (c.reset) {
    patch.selection = [];
    patch.activeLookId = null;
    patch.activeLayerId = null;
  }
  useEditor.setState(patch);
  requestRender();
});

let engine: Engine | null = null;
let renderRequested = true;

export function setEngine(e: Engine | null) {
  engine = e;
  requestRender();
}
export const getEngine = () => engine;

/** Ask the viewport to draw a new frame on the next animation frame. */
export function requestRender() {
  renderRequested = true;
}
/** Used by the viewport's frame loop. */
/** Set `external` when a module drives the frame during playback (frames/playback.ts); the viewport then does not advance it. */
export const playbackDriver = { external: false };

export function consumeRenderRequest(): boolean {
  const r = renderRequested;
  renderRequested = false;
  return r;
}

export const doc = (): PDDocument => docStore.doc;

/** Look used for new strokes. */
export function activeLook(): Look | undefined {
  const d = docStore.doc;
  const id = useEditor.getState().activeLookId ?? d.settings.defaultLook;
  return d.looks.find((l) => l.id === id) ?? d.looks[0];
}

export function activeLayerId(): Id | undefined {
  const d = docStore.doc;
  const id = useEditor.getState().activeLayerId;
  return (d.layers.find((l) => l.id === id) ?? d.layers[0])?.id;
}

/** Layer + drawing new strokes go into at the current frame (undefined if none covers the frame). */
export function activeDrawing() {
  const d = docStore.doc;
  const layer = d.layers.find((l) => l.id === activeLayerId());
  if (!layer) return undefined;
  const drawing = drawingAt(layer, useEditor.getState().frame);
  return drawing ? { layer, drawing } : { layer, drawing: undefined };
}

/** Active drawing surface (viewport3d/view3dStore.ts), else the Home Plane. */
export function activeSurfaceId(): Id | undefined {
  const chosen = useView3d.getState().activeSurfaceId;
  if (chosen && docStore.doc.nodes.some((n) => n.id === chosen && n.type === 'surface')) return chosen;
  return findHomePlane(docStore.doc)?.id;
}

// Debug handle for the console and automated checks (dev builds only).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__pd = { docStore, getEngine, useEditor, requestRender };
}
