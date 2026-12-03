/**
 * Editor UI state (Zustand). The document is NOT in here: it lives in the DocStore (see session.ts).
 * `revision` mirrors the DocStore revision so components re-render on document changes.
 */
import { defaultEditorBrush } from '../../io/brushlib/startDocument';
import { create } from 'zustand';
import { type Brush, type Id } from '../../core';
import { identityView, type ViewTransform } from '../../engine/camera';
import { defaultLayout, WORKSPACES, type DockAreaId, type WorkspaceId, type WorkspaceLayout } from './workspaces';

export interface EditorStatus {
  pressure: number;
  dots: number;
  segments: number;
  strokes: number;
  frameMs: number;
  bakes: number;
}

export interface EditorState {
  workspace: WorkspaceId;
  toolId: string;
  selection: Id[];
  view: ViewTransform;
  /** Current frame (playhead). */
  frame: number;
  playing: boolean;
  brush: Brush;
  /** Look for new strokes; null = project default look. */
  activeLookId: Id | null;
  /** Layer new strokes go to; null = first layer. */
  activeLayerId: Id | null;
  /** Mirrors DocStore.revision. */
  revision: number;
  layout: Record<WorkspaceId, WorkspaceLayout>;
  panelsHidden: boolean;
  status: EditorStatus;
  engineError: string | null;
  /** Free-form message in the status strip. */
  message: string;

  setWorkspace(ws: WorkspaceId): void;
  setTool(id: string): void;
  setSelection(ids: Id[]): void;
  setView(v: ViewTransform | ((v: ViewTransform) => ViewTransform)): void;
  setFrame(f: number): void;
  setBrush(patch: Partial<Brush>): void;
  setArea(area: DockAreaId, patch: Partial<WorkspaceLayout[DockAreaId]>): void;
  setStatus(patch: Partial<EditorStatus>): void;
}

const LAYOUT_KEY = 'pd.layout.v1';
const BRUSH_KEY = 'pd.brush.v1';

function loadJson<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

function initialLayout(): Record<WorkspaceId, WorkspaceLayout> {
  const saved = loadJson<Record<WorkspaceId, WorkspaceLayout>>(LAYOUT_KEY);
  const out = {} as Record<WorkspaceId, WorkspaceLayout>;
  for (const w of WORKSPACES) out[w.id] = { ...defaultLayout(w.id), ...(saved?.[w.id] ?? {}) };
  // the Frames toolbar wraps to two rows and a range bar sits under the timeline: a Draw strip still at the
  // old 200 px default (never resized) grows to the new default so layer rows are not squeezed out
  if (saved?.draw?.bottom?.size === 200) out.draw = { ...out.draw, bottom: { ...out.draw.bottom, size: defaultLayout('draw').bottom.size } };
  return out;
}

export const useEditor = create<EditorState>()((set, get) => ({
  workspace: 'draw',
  toolId: 'brush',
  selection: [],
  view: identityView(),
  frame: 0,
  playing: false,
  // first run: the owner's first brush with white ink; afterwards whatever was last used
  brush: { ...defaultEditorBrush(), ...(loadJson<Partial<Brush>>(BRUSH_KEY) ?? {}) },
  activeLookId: null,
  activeLayerId: null,
  revision: 0,
  layout: initialLayout(),
  panelsHidden: false,
  status: { pressure: 0, dots: 0, segments: 0, strokes: 0, frameMs: 0, bakes: 0 },
  engineError: null,
  message: '',

  setWorkspace: (workspace) => set({ workspace }),
  setTool: (toolId) => set({ toolId }),
  setSelection: (selection) => set({ selection }),
  setView: (v) => set({ view: typeof v === 'function' ? v(get().view) : v }),
  setFrame: (frame) => set({ frame: Math.max(0, frame) }),
  setBrush: (patch) => {
    const brush = { ...get().brush, ...patch };
    set({ brush });
    try {
      localStorage.setItem(BRUSH_KEY, JSON.stringify(brush));
    } catch {
      /* storage full or blocked: brush stays in memory */
    }
  },
  setArea: (area, patch) => {
    const ws = get().workspace;
    const layout = { ...get().layout, [ws]: { ...get().layout[ws], [area]: { ...get().layout[ws][area], ...patch } } };
    set({ layout });
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      /* ignore */
    }
  },
  setStatus: (patch) => set({ status: { ...get().status, ...patch } }),
}));
