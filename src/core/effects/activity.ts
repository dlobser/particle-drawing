/**
 * When an effect is on (forces, fluids, feedback trails): `enabled` (keyable, stepped like every boolean
 * track), an optional active range `activeStart` .. `activeEnd` (frames, inclusive; -1 = project start /
 * project end, read live so a range "whole project" follows the project length) and `fadeIn` / `fadeOut`
 * (frames, linear ramps inside the range). The factor multiplies the effect's strength at evaluation.
 * A pure function of (settings, time); the defaults (enabled, -1, -1, 0, 0) give 1 everywhere, so existing
 * files are unchanged.
 *
 *   factor(t) = enabled * [start <= t < end + 1] * min(1, (t - start) / fadeIn) * min(1, (end - t) / fadeOut)
 *
 * e.g. range 40..120 with 10-frame fades: 0 at 30, 0.5 at 45, 1 at 80, 0.5 at 115, 0 at 130.
 */
import { readParam } from '../properties/resolve';
import type { PropertyDef } from '../properties/registry';

export interface ActivitySpec {
  enabled: boolean;
  /** First active frame; -1 = project start. */
  start: number;
  /** Last active frame (inclusive); -1 = project end. */
  end: number;
  fadeIn: number;
  fadeOut: number;
}

export type ActivityState = 'on' | 'off' | 'fading';
export type ActivityReason = 'disabled' | 'before' | 'after' | 'fadeIn' | 'fadeOut' | null;

export interface Activity {
  factor: number;
  state: ActivityState;
  reason: ActivityReason;
}

export const ACTIVITY_PATHS = ['enabled', 'activeStart', 'activeEnd', 'fadeIn', 'fadeOut'] as const;

/** Read the activity settings of an object (prefix e.g. 'feedback.' for layer feedback trails). */
export function readActivity(obj: Record<string, unknown>, owner: string, prefix = ''): ActivitySpec {
  const r = (p: string) => readParam<unknown>(obj, owner, prefix + p);
  const n = (p: string, d: number) => {
    const v = Number(r(p));
    return Number.isFinite(v) ? v : d;
  };
  return { enabled: r('enabled') !== false, start: n('activeStart', -1), end: n('activeEnd', -1), fadeIn: Math.max(0, n('fadeIn', 0)), fadeOut: Math.max(0, n('fadeOut', 0)) };
}

/** Resolved [first, last] active frames (inclusive) for a project of `frames` frames. */
export function activeRange(a: Pick<ActivitySpec, 'start' | 'end'>, frames: number): [number, number] {
  const lo = a.start < 0 ? 0 : a.start;
  const hi = a.end < 0 ? Math.max(0, frames - 1) : a.end;
  return [lo, Math.max(lo, hi)];
}

/** Range and fades only (no enabled), at time t (frames, may be fractional). */
export function rangeFactor(a: ActivitySpec, t: number, frames: number): Activity {
  const [lo, hi] = activeRange(a, frames);
  if (t < lo) return { factor: 0, state: 'off', reason: 'before' };
  if (t >= hi + 1) return { factor: 0, state: 'off', reason: 'after' };
  // an open end (-1) has no ramp at the project edge unless asked for
  const fin = a.fadeIn > 0 ? Math.min(1, (t - lo) / a.fadeIn) : 1;
  const fout = a.fadeOut > 0 ? Math.min(1, Math.max(0, (hi - t) / a.fadeOut)) : 1;
  const factor = Math.max(0, Math.min(fin, fout));
  if (factor >= 1) return { factor: 1, state: 'on', reason: null };
  if (factor <= 0) return { factor: 0, state: 'off', reason: fout <= 0 ? 'after' : 'before' };
  return { factor, state: 'fading', reason: fin < fout ? 'fadeIn' : 'fadeOut' };
}

export function activityAt(a: ActivitySpec, t: number, frames: number): Activity {
  if (!a.enabled) return { factor: 0, state: 'off', reason: 'disabled' };
  return rangeFactor(a, t, frames);
}

/** True when the settings differ from "always on" (the timeline draws a range, the Inspector a badge). */
export function hasActivityRange(a: ActivitySpec): boolean {
  return a.start >= 0 || a.end >= 0 || a.fadeIn > 0 || a.fadeOut > 0;
}

/** Registered activity properties for an owner (group "Active"). `enabled` is skipped when the owner registers its own. */
export function activityProps(owner: string, prefix = '', withEnabled = false): PropertyDef[] {
  const p = (path: string, label: string, def: number, extra: Partial<PropertyDef> = {}): PropertyDef =>
    ({ owner, path: prefix + path, label, type: 'int', default: def, keyable: false, group: 'Active', ...extra });
  return [
    ...(withEnabled ? [{ owner, path: `${prefix}enabled`, label: 'Enabled', type: 'boolean', default: true, keyable: true, group: 'Active' } as PropertyDef] : []),
    p('activeStart', 'From frame', -1, { min: -1, softMax: 1000, description: '-1 = from the project start.' }),
    p('activeEnd', 'To frame', -1, { min: -1, softMax: 1000, description: '-1 = to the project end (follows the project length).' }),
    p('fadeIn', 'Fade in', 0, { min: 0, softMax: 120, unit: 'fr' }),
    p('fadeOut', 'Fade out', 0, { min: 0, softMax: 120, unit: 'fr' }),
  ];
}
