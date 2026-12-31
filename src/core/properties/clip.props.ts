/**
 * Clip fields (core/comps; a clip is a placement of a comp on a comp layer). Owner 'clip': clips are found
 * by id like top-level objects (core/lookup.ts), so tracks, drivers, setProperty and the inspector work on
 * them. Timing fields (start, length, srcIn, speed) are edited through the clip commands
 * (core/comps/commands.ts) so neighbours and keys stay consistent; they are listed here for the inspector.
 */
import { registerProperties } from './registry';

const ORDERS = ['XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'].map((v) => ({ value: v, label: v }));

registerProperties([
  { owner: 'clip', path: 'name', label: 'Name', type: 'string', default: '', keyable: false, group: 'Clip' },
  { owner: 'clip', path: 'visible', label: 'Visible', type: 'boolean', default: true, keyable: true, group: 'Clip' },
  {
    owner: 'clip', path: 'mode', label: 'Mode', type: 'enum', default: 'scene', keyable: false, group: 'Clip',
    options: [{ value: 'scene', label: 'In this scene' }, { value: 'render', label: 'Rendered separately' }],
    description: 'In this scene: the comp\'s strokes are drawn in this comp\'s 3D scene, through this camera. Rendered separately: the comp is rendered through its own camera and placed here as a picture.',
  },
  { owner: 'clip', path: 'opacity', label: 'Opacity', type: 'number', default: 1, min: 0, max: 1, step: 0.01, keyable: true, group: 'Clip' },

  { owner: 'clip', path: 'transform.t', label: 'Position', type: 'vec3', default: [0, 0, 0], keyable: true, group: 'Transform' },
  { owner: 'clip', path: 'transform.r', label: 'Rotation', type: 'vec3', default: [0, 0, 0], unit: 'deg', keyable: true, group: 'Transform' },
  { owner: 'clip', path: 'transform.s', label: 'Scale', type: 'vec3', default: [1, 1, 1], keyable: true, group: 'Transform' },
  { owner: 'clip', path: 'transform.order', label: 'Rotate order', type: 'enum', default: 'XYZ', options: ORDERS, keyable: false, group: 'Transform' },
  {
    owner: 'clip', path: 'anchor', label: 'Anchor', type: 'vec3', default: [0, 0, 0], keyable: true, group: 'Transform',
    description: 'Point of the comp (its units, 0 = centre of its frame) placed at Position; rotation and scale turn around it.',
  },

  { owner: 'clip', path: 'start', label: 'Start', type: 'int', default: 0, keyable: false, group: 'Time', unit: 'frames' },
  { owner: 'clip', path: 'length', label: 'Length', type: 'int', default: 1, min: 1, keyable: false, group: 'Time', unit: 'frames' },
  { owner: 'clip', path: 'srcIn', label: 'Source in', type: 'number', default: 0, keyable: false, group: 'Time', unit: 'frames', description: 'First frame of the comp the clip plays (the lowest one when reversed).' },
  { owner: 'clip', path: 'speed', label: 'Speed', type: 'number', default: 1, softMin: 0.1, softMax: 4, step: 0.05, keyable: false, group: 'Time', description: 'Comp frames per frame here. Negative plays backwards.' },
  { owner: 'clip', path: 'reverse', label: 'Reverse', type: 'boolean', default: false, keyable: false, group: 'Time' },
  {
    owner: 'clip', path: 'loop', label: 'Past the end of the comp', type: 'enum', default: 'none', keyable: false, group: 'Time',
    options: [{ value: 'none', label: 'Nothing' }, { value: 'hold', label: 'Hold the last frame' }, { value: 'loop', label: 'Loop' }, { value: 'pingpong', label: 'Ping-pong' }],
    description: 'What plays when the clip reaches past the comp\'s frames.',
  },
  { owner: 'clip', path: 'freeze', label: 'Freeze', type: 'boolean', default: false, keyable: true, group: 'Time' },
  { owner: 'clip', path: 'freezeFrame', label: 'Freeze frame', type: 'number', default: 0, keyable: true, group: 'Time', unit: 'frames' },
  { owner: 'clip', path: 'remap', label: 'Time remap', type: 'boolean', default: false, keyable: false, group: 'Time' },
  { owner: 'clip', path: 'remapTime', label: 'Comp time', type: 'number', default: 0, keyable: true, group: 'Time', unit: 'frames', description: 'With Time remap on: the comp frame shown now. Key it to retime freely.' },
]);
