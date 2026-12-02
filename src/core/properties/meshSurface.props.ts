/** Mesh surface fields (surface nodes with shape 'mesh', core/nodes/meshSurface.node.ts); shown by the Mesh panel. */
import { registerProperties } from './registry';

const O = 'meshSurface';

registerProperties([
  { owner: O, path: 'meshDisplay', label: 'Display', type: 'enum', default: 'flat', keyable: false, group: 'Display',
    options: [{ value: 'flat', label: 'Flat shaded' }, { value: 'wire', label: 'Wireframe' }, { value: 'texture', label: 'Texture' }, { value: 'hidden', label: 'Hidden' }] },
  { owner: O, path: 'meshColor', label: 'Colour', type: 'color', default: [0.62, 0.66, 0.72, 1], keyable: true, group: 'Display' },
  { owner: O, path: 'meshBlocker', label: 'Hide strokes behind it', type: 'boolean', default: false, keyable: false, group: 'Display',
    description: 'Invisible blocker: strokes on the far side of the model are hidden (uses a depth buffer for this scene).' },
  { owner: O, path: 'meshRender', label: 'Show in file renders', type: 'boolean', default: false, keyable: false, group: 'Display' },
  { owner: O, path: 'meshOffset', label: 'Stroke offset', type: 'number', default: 1.5, min: 0, softMax: 20, step: 0.1, keyable: false, group: 'Drawing',
    description: 'New strokes float this far above the surface (local units).' },
  { owner: O, path: 'meshAnim.clip', label: 'Clip', type: 'int', default: 0, min: -1, keyable: false, group: 'Animation', description: '-1 = rest pose' },
  { owner: O, path: 'meshAnim.offset', label: 'Start frame', type: 'number', default: 0, step: 1, keyable: true, group: 'Animation' },
  { owner: O, path: 'meshAnim.speed', label: 'Speed', type: 'number', default: 1, softMin: -2, softMax: 4, step: 0.05, keyable: true, group: 'Animation' },
  { owner: O, path: 'meshAnim.loop', label: 'Loop', type: 'enum', default: 'loop', keyable: false, group: 'Animation',
    options: [{ value: 'loop', label: 'Loop' }, { value: 'once', label: 'Once (hold)' }, { value: 'pingpong', label: 'Ping-pong' }] },
]);
