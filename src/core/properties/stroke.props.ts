import { registerProperties } from './registry';

registerProperties([
  { owner: 'stroke', path: 'color', label: 'Colour', type: 'color', default: [0.08, 0.08, 0.1, 1], keyable: true, group: 'Stroke' },
  { owner: 'stroke', path: 'look', label: 'Look', type: 'string', default: '', keyable: false, group: 'Stroke' },
  { owner: 'stroke', path: 'visible', label: 'Visible', type: 'boolean', default: true, keyable: false, group: 'Stroke' },
  { owner: 'stroke', path: 'seed', label: 'Seed', type: 'int', default: 1, min: 0, keyable: false, group: 'Stroke' },
]);
