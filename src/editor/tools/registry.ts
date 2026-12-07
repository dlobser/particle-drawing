/**
 * Tool registry. Each src/editor/tools/*.tool.ts registers one tool. The viewport routes pointer
 * events on the canvas to the active tool's handlers. View navigation (middle-drag pan, wheel zoom,
 * Space-drag pan, Shift+Space-drag rotate) is handled by the viewport before tools see events.
 */
import type { Vec3, Id } from '../../core';
import { createRegistry } from '../../core/registry';
import type { DocStore } from '../../core/store';
import type { Engine, FrameView } from '../../engine';
import type { WorkspaceId } from '../state/workspaces';
import type { DynamicFeature } from '../../core/simpleMode';

export interface ToolContext {
  store: DocStore;
  engine: Engine | null;
  canvas: HTMLCanvasElement;
  /** Pointer position in canvas device pixels. */
  toCanvasPx(e: PointerEvent | MouseEvent): [number, number];
  /** Camera/view matrices for the current frame (pure maths, works before any GPU frame). */
  frameView(): FrameView;
  /** Ray-cast a canvas pixel onto the active surface; returns surface-local coords. */
  hitSurface(px: number, py: number): { local: Vec3; surfaceId: Id } | null;
  /** Canvas px per world unit at the home plane (for brush cursors, tolerances). */
  pxPerUnit(): number;
  requestRender(): void;
}

export interface ToolDef {
  id: string;
  label: string;
  /** Short glyph or 1-2 letters shown in the tool strip (no image assets needed). */
  icon: string;
  /** Single key or combo, e.g. "B" or "Shift+E". */
  shortcut?: string;
  /** CSS cursor while active over the canvas. */
  cursor?: string;
  order?: number;
  /** Workspaces where the tool shows in the strip (default all). */
  workspaces?: WorkspaceId[];
  /**
   * Belongs to a dynamic feature (core/simpleMode.ts): not in the strip and no shortcut in simple mode
   * (an active one switches to the brush). Unflagged = always shown.
   */
  dynamic?: DynamicFeature;
  onActivate?(ctx: ToolContext): void;
  onDeactivate?(ctx: ToolContext): void;
  onPointerDown?(e: PointerEvent, ctx: ToolContext): void;
  onPointerMove?(e: PointerEvent, ctx: ToolContext): void;
  onPointerUp?(e: PointerEvent, ctx: ToolContext): void;
  /** Hover (no buttons) moves arrive here too, via onPointerMove. Escape/cancel: */
  onCancel?(ctx: ToolContext): void;
  /** Draw on the 2D overlay canvas (device px) after each frame. */
  drawOverlay?(g: CanvasRenderingContext2D, ctx: ToolContext, pointer: [number, number] | null): void;
}

export const tools = createRegistry<ToolDef>('tool');

export function registerTool(def: ToolDef): ToolDef {
  return tools.register(def);
}
