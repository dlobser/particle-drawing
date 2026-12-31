/**
 * Brush extension hooks: features that need to see the pen stroke as it is drawn (wet brush, ...)
 * register here instead of editing brush.tool.ts. Called by brush.tool.ts:
 *   begin   at pointer-down (brush already converted to surface units)
 *   sample  per accepted pen sample, before the engine live stroke appends it
 *   liveColor  optional colour override for the live stroke (first non-null wins)
 *   finish  at pen-up, right before AddStroke executes (may mutate the new stroke)
 */
import type { Brush, Id, PenSample, RGBA, Stroke, Vec3 } from '../../core';

export interface BrushHook {
  id: string;
  begin?(info: { brush: Brush; surfaceId: Id; seed: number; /** Surface units per brush unit at the pen. */ unitScale?: number }): void;
  sample?(s: PenSample, local: Vec3): void;
  liveColor?(): RGBA | null;
  finish?(stroke: Stroke, samples: PenSample[]): void;
}

export const brushHooks: BrushHook[] = [];

/** Register (or replace by id) a brush hook. Returns an unregister function. */
export function registerBrushHook(h: BrushHook): () => void {
  const i = brushHooks.findIndex((x) => x.id === h.id);
  if (i >= 0) brushHooks[i] = h;
  else brushHooks.push(h);
  return () => {
    const j = brushHooks.indexOf(h);
    if (j >= 0) brushHooks.splice(j, 1);
  };
}

/** Run one hook phase, isolating failures so a broken hook never loses a stroke. */
export function runBrushHooks(fn: (h: BrushHook) => void): void {
  for (const h of brushHooks) {
    try {
      fn(h);
    } catch (err) {
      console.error(`brush hook ${h.id} failed`, err);
    }
  }
}

/** First non-null live colour override, if any. */
export function hookLiveColor(): RGBA | null {
  for (const h of brushHooks) {
    try {
      const c = h.liveColor?.();
      if (c) return c;
    } catch (err) {
      console.error(`brush hook ${h.id} failed`, err);
    }
  }
  return null;
}
