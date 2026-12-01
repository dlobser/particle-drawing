/**
 * Panel registry. Each src/editor/panels/*.panel.tsx registers one panel into a dock area.
 * Areas: left (beside the tool strip), right (tabbed column), bottom (tabbed strip).
 */
import type { ComponentType } from 'react';
import { createRegistry } from '../../core/registry';
import type { DockAreaId, WorkspaceId } from '../state/workspaces';

export interface PanelDef {
  id: string;
  title: string;
  area: DockAreaId;
  component: ComponentType;
  order?: number;
  /** Workspaces where the panel is present (default all). */
  workspaces?: WorkspaceId[];
}

export const panels = createRegistry<PanelDef>('panel');

export function registerPanel(def: PanelDef): PanelDef {
  return panels.register(def);
}
