/**
 * Dashes (spec "echo" > Dashes). Owner "stroke", paths under `dash`. Lengths in units.
 * `dash.pattern` is a list of dash-length multipliers (long, short, short = "1 0.4 0.4"); the
 * inspector edits it as text, readers accept an array or a string. `count` 0 = not fitted.
 */
import { registerProperties } from './registry';

const G = 'Dashes';
const ONE = { keys: [[0, 1, 0, 0], [1, 1, 0, 0]] };

registerProperties([
  { owner: 'stroke', path: 'dash.enabled', label: 'Dashes', type: 'boolean', default: false, keyable: false, group: G },
  { owner: 'stroke', path: 'dash.length', label: 'Length', type: 'number', default: 40, min: 0.1, softMax: 400, step: 0.5, unit: 'units', keyable: true, group: G },
  { owner: 'stroke', path: 'dash.gap', label: 'Gap', type: 'number', default: 20, min: 0, softMax: 400, step: 0.5, unit: 'units', keyable: true, group: G },
  { owner: 'stroke', path: 'dash.offset', label: 'Offset', type: 'number', default: 0, softMin: -400, softMax: 400, step: 0.5, unit: 'units', keyable: true, group: G,
    description: 'Key this to make the dashes travel.' },
  { owner: 'stroke', path: 'dash.speed', label: 'Speed', type: 'number', default: 0, softMin: -400, softMax: 400, step: 1, unit: 'units/s', keyable: true, group: G },
  { owner: 'stroke', path: 'dash.count', label: 'Fit count', type: 'int', default: 0, min: 0, softMax: 100, keyable: false, group: G,
    description: 'Fit exactly N dashes to the line (0 = use length and gap).' },
  { owner: 'stroke', path: 'dash.lengthCurve', label: 'Length along line', type: 'curve', default: ONE, keyable: false, group: G },
  { owner: 'stroke', path: 'dash.gapCurve', label: 'Gap along line', type: 'curve', default: ONE, keyable: false, group: G },
  { owner: 'stroke', path: 'dash.shape', label: 'Dash shape', type: 'curve', default: ONE, keyable: false, group: G },
  { owner: 'stroke', path: 'dash.jitter', label: 'Jitter', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: G },
  { owner: 'stroke', path: 'dash.seed', label: 'Seed', type: 'int', default: 1, min: 0, keyable: false, group: G },
  { owner: 'stroke', path: 'dash.pattern', label: 'Pattern', type: 'string', default: [], keyable: false, group: G,
    description: 'Dash length multipliers, e.g. "1 0.4 0.4" (empty = plain dashes)' },
]);
