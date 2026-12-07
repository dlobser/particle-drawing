/**
 * Simple mode (docs/DECISIONS.md "Simple mode"): one document setting, `settings.simpleMode`, that turns
 * off every dynamic feature so the file behaves like a classic 2D animation package (draw frames, key
 * transforms / shape keys / properties, cameras, audio playback). Non-destructive: nothing in the
 * document is changed or deleted; evaluation just skips the dynamic systems while it is on, and switching
 * it off restores everything exactly. The viewport and file renders follow it alike (it is document data).
 *
 * The engine reads it in one place per stage (engine/evaluate.ts `scene.simple`, the bake cache, the
 * parameter table); the editor hides registrations flagged with `dynamic: <feature>` (menus, panels,
 * tools, actions and their shortcuts, Inspector / Look property groups).
 */
import type { Settings } from './types';

/** Path of the switch under settings (owner `settings`, registered in settings.props.ts). */
export const SIMPLE_MODE_PATH = 'simpleMode';

/** The dynamic systems simple mode turns off. A registration names the one it belongs to. */
export type DynamicFeature =
  | 'forces' // forces of every kind, vector fields, force tools
  | 'fluid' // Navier-Stokes fluid
  | 'smear' // smear tool and smear deformation, bleed
  | 'echo' // echo copies
  | 'feedback' // feedback trails
  | 'drivers' // drivers, expressions, audio-driven values
  | 'tween' // in-betweening between drawings
  | 'depth' // depth effects (fog, depth colour, depth of field...)
  | 'accumulation' // accumulation passes, motion blur, progressive viewport
  | 'drawon' // draw-on / Animate On / group reveal
  | 'effects'; // the combined effects list of a stroke

export const DYNAMIC_FEATURE_LABELS: Record<DynamicFeature, string> = {
  forces: 'Forces and vector fields',
  fluid: 'Fluid',
  smear: 'Smear and bleed',
  echo: 'Echoes',
  feedback: 'Feedback trails',
  drivers: 'Drivers, expressions and audio-driven values',
  tween: 'Tweens (in-betweens between drawings)',
  depth: 'Depth effects',
  accumulation: 'Accumulation passes, motion blur, progressive viewport',
  drawon: 'Draw-on and Animate On',
  effects: 'Effects list',
};

/** Is simple mode on for these (document or evaluated) settings? */
export function isSimpleMode(settings: Settings | { [k: string]: unknown } | undefined | null): boolean {
  return settings?.[SIMPLE_MODE_PATH] === true;
}

/** Should a registration flagged `dynamic` be shown? Unflagged items always are (default "shown"). */
export function shownInMode(item: { dynamic?: DynamicFeature | null }, simple: boolean): boolean {
  return !simple || !item.dynamic;
}
