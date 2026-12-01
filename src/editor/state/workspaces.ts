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

export function defaultLayout(ws: WorkspaceId): WorkspaceLayout {
  return {
    left: { size: 240, collapsed: false },
    right: { size: 320, collapsed: false },
    bottom: { size: ws === 'animate' ? 300 : 160, collapsed: ws === 'draw' },
  };
}
