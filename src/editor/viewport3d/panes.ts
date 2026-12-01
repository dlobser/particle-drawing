/**
 * Coordination between the two panes that share one engine. The render pane (shell/Viewport.tsx)
 * owns the engine and the frame loop; the work pane registers a renderer here. The engine keeps
 * picking data for the LAST frame it rendered, so the active pane (pointer last over it) renders
 * last, and a pane about to receive a click re-renders first if it was not the last one.
 */
import type { Engine } from '../../engine';
import { useView3d, visiblePanes, type PaneId } from './view3dStore';

type PaneRenderer = (engine: Engine) => void;

let workRenderer: PaneRenderer | null = null;
let renderRenderer: PaneRenderer | null = null;
let lastRendered: PaneId = 'render';

export function setPaneRenderer(pane: PaneId, fn: PaneRenderer | null) {
  if (pane === 'work') workRenderer = fn;
  else renderRenderer = fn;
}

export function markRendered(pane: PaneId) {
  lastRendered = pane;
}

/** Called by the render pane's loop before ('before') and after ('after') its own frame. */
export function renderWorkPane(engine: Engine, when: 'before' | 'after') {
  const s = useView3d.getState();
  if (!workRenderer || !visiblePanes(s).includes('work')) return;
  const workLast = s.activePane === 'work';
  if ((when === 'after') !== workLast) return;
  workRenderer(engine);
  lastRendered = 'work';
}

/** Make sure the engine's last frame (picking, outlines) belongs to `pane`. */
export function ensureLastFrame(pane: PaneId, engine: Engine | null) {
  if (!engine || lastRendered === pane) return;
  const fn = pane === 'work' ? workRenderer : renderRenderer;
  if (fn) {
    fn(engine);
    lastRendered = pane;
  }
}
