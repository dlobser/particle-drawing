import { registerProperties } from './registry';

registerProperties([
  { owner: 'node', path: 'name', label: 'Name', type: 'string', default: '', keyable: false, group: 'Node' },
  { owner: 'node', path: 'visible', label: 'Visible', type: 'boolean', default: true, keyable: false, group: 'Node' },
  { owner: 'node', path: 'transform.t', label: 'Position', type: 'vec3', default: [0, 0, 0], keyable: true, group: 'Transform' },
  { owner: 'node', path: 'transform.r', label: 'Rotation', type: 'vec3', default: [0, 0, 0], unit: 'deg', keyable: true, group: 'Transform' },
  { owner: 'node', path: 'transform.s', label: 'Scale', type: 'vec3', default: [1, 1, 1], keyable: true, group: 'Transform' },
]);
