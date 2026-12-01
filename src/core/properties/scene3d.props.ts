/**
 * 3D scene properties (spec "space" / "cameras"): surface shape options, camera sensor and
 * orthographic height, rotation order and pivot, and constraint parameters (keyable, so camera
 * hand-offs and look-at weights can be animated). Constraint objects live at node.constraints.*.
 */
import { registerProperties } from './registry';

const ORDERS = ['XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'].map((v) => ({ value: v, label: v }));

registerProperties([
  { owner: 'node', path: 'transform.order', label: 'Rotate order', type: 'enum', default: 'XYZ', options: ORDERS, keyable: false, group: 'Transform', order: 4 },
  { owner: 'node', path: 'transform.pivot', label: 'Pivot', type: 'vec3', default: [0, 0, 0], keyable: true, group: 'Transform', order: 5 },

  {
    owner: 'node:surface', path: 'shape', label: 'Shape', type: 'enum', default: 'plane', keyable: false, group: 'Surface',
    options: [{ value: 'plane', label: 'Plane' }, { value: 'sphere', label: 'Sphere' }, { value: 'cylinder', label: 'Cylinder' }],
  },
  {
    owner: 'node:surface', path: 'side', label: 'Draw on', type: 'enum', default: 'outside', keyable: false, group: 'Surface',
    options: [{ value: 'outside', label: 'Outside (nearest hit)' }, { value: 'inside', label: 'Inside (far hit)' }],
  },
  {
    owner: 'node:surface', path: 'extent', label: 'Cylinder', type: 'enum', default: 'infinite', keyable: false, group: 'Surface',
    options: [{ value: 'infinite', label: 'Infinite' }, { value: 'open', label: 'Open ends' }, { value: 'capped', label: 'Capped' }],
  },
  { owner: 'node:surface', path: 'halfHeight', label: 'Half height', type: 'number', default: 1, min: 0.01, softMax: 10, keyable: true, group: 'Surface' },

  { owner: 'node:camera', path: 'sensorHeight', label: 'Sensor height', type: 'number', default: 24, min: 1, softMax: 60, unit: 'mm', keyable: false, group: 'Camera' },
  { owner: 'node:camera', path: 'orthoHeight', label: 'Ortho height', type: 'number', default: 1080, min: 1, keyable: true, group: 'Camera' },

  { owner: 'node', path: 'constraints.lookAt.weight', label: 'Look-at weight', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: 'Constraints' },
  { owner: 'node', path: 'constraints.lookAt.offset', label: 'Look-at offset', type: 'vec3', default: [0, 0, 0], keyable: true, group: 'Constraints' },
  { owner: 'node', path: 'constraints.lookAt.up', label: 'Up vector', type: 'vec3', default: [0, 1, 0], keyable: false, group: 'Constraints' },
  { owner: 'node', path: 'constraints.path.u', label: 'Path position', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: 'Constraints' },
  { owner: 'node', path: 'constraints.path.weight', label: 'Path weight', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: 'Constraints' },
  { owner: 'node', path: 'constraints.path.face', label: 'Face along path', type: 'boolean', default: false, keyable: false, group: 'Constraints' },
  { owner: 'node', path: 'constraints.path.bank', label: 'Bank', type: 'number', default: 0, softMin: -90, softMax: 90, keyable: true, group: 'Constraints' },
  { owner: 'node', path: 'constraints.parent.weight', label: 'Parent weight', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: 'Constraints' },
  {
    owner: 'node', path: 'constraints.parent.mode', label: 'Parent follows', type: 'enum', default: 'full', keyable: false, group: 'Constraints',
    options: [{ value: 'full', label: 'Position + rotation' }, { value: 'position', label: 'Position only' }, { value: 'rotation', label: 'Rotation only' }],
  },
  { owner: 'node', path: 'constraints.noise.amplitude', label: 'Shake (deg)', type: 'vec3', default: [0.6, 0.8, 0.3], keyable: true, group: 'Constraints' },
  { owner: 'node', path: 'constraints.noise.frequency', label: 'Shake speed', type: 'number', default: 0.7, min: 0, softMax: 10, unit: 'Hz', keyable: true, group: 'Constraints' },
  { owner: 'node', path: 'constraints.noise.weight', label: 'Shake weight', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: 'Constraints' },
  { owner: 'node', path: 'constraints.noise.seed', label: 'Shake seed', type: 'int', default: 1, min: 0, keyable: false, group: 'Constraints' },

  {
    owner: 'layer', path: 'depthSort', label: 'Draw order', type: 'enum', default: 'order', keyable: false, group: 'Layer',
    options: [{ value: 'order', label: 'Stroke order' }, { value: 'depth', label: 'Sort by depth' }],
  },
]);
