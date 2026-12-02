/** Whole-stroke channel multipliers (core/drivers/channelScale.ts), keyable and drivable. */
import { registerProperties } from './registry';

const G = 'Channel multipliers';
registerProperties([
  { owner: 'stroke', path: 'channelMul.width', label: 'Width ×', type: 'number', default: 1, min: 0, softMax: 4, step: 0.01, keyable: true, group: G, order: 900 },
  { owner: 'stroke', path: 'channelMul.opacity', label: 'Opacity ×', type: 'number', default: 1, min: 0, softMax: 2, step: 0.01, keyable: true, group: G, order: 901 },
  { owner: 'stroke', path: 'channelMul.density', label: 'Density ×', type: 'number', default: 1, min: 0, softMax: 4, step: 0.01, keyable: true, group: G, order: 902 },
  { owner: 'stroke', path: 'channelMul.dotSize', label: 'Dot size ×', type: 'number', default: 1, min: 0, softMax: 4, step: 0.01, keyable: true, group: G, order: 903 },
  { owner: 'stroke', path: 'channelMul.scatter', label: 'Scatter ×', type: 'number', default: 1, min: 0, softMax: 4, step: 0.01, keyable: true, group: G, order: 904 },
  { owner: 'stroke', path: 'channelOffset.hue', label: 'Hue shift', type: 'number', default: 0, softMin: -180, softMax: 180, step: 1, unit: 'deg', keyable: true, group: G, order: 905 },
]);
