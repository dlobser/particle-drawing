/**
 * Small hooks into the Frames tab for features that decorate layer rows (editor/tween): extra drawing on
 * a layer's cell row, extra buttons in the layer header, and cell clicks they want to handle first.
 * Push into the arrays from the feature's own module; the Frames panel calls them in order.
 */
import type { ComponentType } from 'react';
import type { Layer } from '../../core';
import type { TimeAxis } from './ruler';

export interface RowPaintArgs {
  g: CanvasRenderingContext2D;
  layer: Layer;
  /** Row top (css px) and height. */
  y: number;
  h: number;
  /** Visible width (css px). */
  w: number;
  axis: TimeAxis;
  activeLayer: boolean;
}

/** Painted after a layer's drawings, before the selection and playhead. */
export const rowPainters: ((a: RowPaintArgs) => void)[] = [];

/** Extra controls in the layer header (before the blend menu). */
export const layerHeaderExtras: ComponentType<{ layer: Layer }>[] = [];

export interface CellDownArgs {
  layer: Layer;
  frame: number;
  /** Pointer x / y inside the row (css px). */
  x: number;
  yInRow: number;
  h: number;
  axis: TimeAxis;
  event: PointerEvent | React.PointerEvent;
}

/** Return true to consume a left click on a layer row (before hold-edge / select / move handling). */
export const cellDownHandlers: ((a: CellDownArgs) => boolean)[] = [];

/** Subscribers redraw the Frames tab when a decorator's own state changes. */
const listeners = new Set<() => void>();
export function onFramesDecorChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function framesDecorChanged(): void {
  for (const fn of listeners) fn();
}
