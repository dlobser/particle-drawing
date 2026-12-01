/** Named presets for response curves (input -> output, 0..1) and cross-section profiles (density over width). */
import type { Curve1D } from './curve1d';

export const RESPONSE_PRESETS: Record<string, Curve1D> = {
  linear: { keys: [[0, 0, 1, 1], [1, 1, 1, 1]] },
  easeIn: { keys: [[0, 0, 0, 0], [1, 1, 2, 2]] },
  easeOut: { keys: [[0, 0, 2, 2], [1, 1, 0, 0]] },
  S: { keys: [[0, 0, 0, 0], [1, 1, 0, 0]] },
  inverse: { keys: [[0, 1, -1, -1], [1, 0, -1, -1]] },
  step: { keys: [[0, 0], [0.5, 1]], interp: 'step' },
  bell: { keys: [[0, 0, 0, 0], [0.5, 1, 0, 0], [1, 0, 0, 0]] },
};

export const PROFILE_PRESETS: Record<string, Curve1D> = {
  even: { keys: [[0, 1, 0, 0], [1, 1, 0, 0]] },
  centre: { keys: [[0, 0, 0, 0], [0.5, 1, 0, 0], [1, 0, 0, 0]] },
  edges: { keys: [[0, 1, 0, 0], [0.5, 0.08, 0, 0], [1, 1, 0, 0]] },
  hollow: { keys: [[0, 0, 0, 0], [0.2, 1, 0, 0], [0.5, 0, 0, 0], [0.8, 1, 0, 0], [1, 0, 0, 0]] },
  oneSided: { keys: [[0, 1, 0, 0], [1, 0.05, 0, 0]] },
  doubleLine: { keys: [[0, 0, 0, 0], [0.25, 1, 0, 0], [0.42, 0, 0, 0], [0.58, 0, 0, 0], [0.75, 1, 0, 0], [1, 0, 0, 0]] },
  softBell: { keys: [[0, 0.15, 0, 0], [0.5, 1, 0, 0], [1, 0.15, 0, 0]] },
};

export const cloneCurve = (c: Curve1D): Curve1D => ({
  ...c,
  keys: c.keys.map((k) => [...k] as Curve1D['keys'][number]),
});
