import { registerProperties } from './registry';

registerProperties([
  { owner: 'curve', path: 'name', label: 'Name', type: 'string', default: '', keyable: false },
  { owner: 'look', path: 'name', label: 'Name', type: 'string', default: 'Look', keyable: false },
  { owner: 'layer', path: 'name', label: 'Name', type: 'string', default: 'Layer', keyable: false },
  { owner: 'layer', path: 'visible', label: 'Visible', type: 'boolean', default: true, keyable: false },
  { owner: 'layer', path: 'opacity', label: 'Opacity', type: 'number', default: 1, min: 0, max: 1, keyable: true },
]);
