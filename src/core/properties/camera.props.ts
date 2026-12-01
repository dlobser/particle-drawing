import { registerProperties } from './registry';

registerProperties([
  {
    owner: 'node:camera', path: 'projection', label: 'Projection', type: 'enum', default: 'perspective', keyable: false, group: 'Camera',
    options: [{ value: 'perspective', label: 'Perspective' }, { value: 'orthographic', label: 'Orthographic' }],
  },
  { owner: 'node:camera', path: 'focalLength', label: 'Focal length', type: 'number', default: 35, min: 1, softMax: 300, unit: 'mm', keyable: true, group: 'Camera' },
  { owner: 'node:camera', path: 'focusDistance', label: 'Focus distance', type: 'number', default: 2000, min: 0, keyable: true, group: 'Camera' },
  { owner: 'node:camera', path: 'aperture', label: 'Aperture', type: 'number', default: 0, min: 0, softMax: 10, keyable: true, group: 'Camera' },
  { owner: 'node:camera', path: 'near', label: 'Near clip', type: 'number', default: 1, min: 0.001, keyable: false, group: 'Camera' },
  { owner: 'node:camera', path: 'far', label: 'Far clip', type: 'number', default: 100000, min: 1, keyable: false, group: 'Camera' },
]);
