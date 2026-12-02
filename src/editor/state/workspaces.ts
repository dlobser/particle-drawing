/** The four workspaces (spec section "workspace"). Panels choose which workspaces they appear in. */
export type WorkspaceId = 'draw' | 'edit' | 'animate' | 'render';

export const WORKSPACES: { id: WorkspaceId; label: string }[] = [
  { id: 'draw', label: 'Draw' },
  { id: 'edit', label: 'Edit' },
  { id: 'animate', label: 'Animate' },
  { id: 'render', label: 'Render' },
];

export type DockAreaId = 'left' | 'right' | 'bottom';

export interface AreaLayout {
  /** px: width for left/right, height for bottom. */
  size: number;
  collapsed: boolean;
  /** Active tab (panel id). */
  active?: string;
}

export type WorkspaceLayout = Record<DockAreaId, AreaLayout>;

/**
 * Default arrangement per workspace (spec "workspace"): Draw = big canvas, Brush on hand, a thin Frames
 * strip; Edit = Outliner and manipulators with the timeline at mid height; Animate = tall Timeline
 * (dope sheet) with the Inspector; Render = camera / output panels, no timeline.
 */
export function defaultLayout(ws: WorkspaceId): WorkspaceLayout {
  const right: Record<WorkspaceId, string> = { draw: 'brush', edit: 'outliner', animate: 'inspector', render: 'cameras' };
  // Draw: tall enough for the two-row Frames toolbar, range bar, ruler and three layer rows at 900 px
  const bottom: Record<WorkspaceId, number> = { draw: 264, edit: 220, animate: 320, render: 160 };
  return {
    left: { size: 240, collapsed: false },
    right: { size: ws === 'draw' ? 300 : 320, collapsed: false, active: right[ws] },
    bottom: { size: bottom[ws], collapsed: false, active: 'timeline' },
  };
}
