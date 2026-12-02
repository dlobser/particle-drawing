/** Timeline (spec "frames"): layer fields and project timing fields used by the Frames panel. */
import { registerProperties } from './registry';

export const LAYER_COLOR_TAGS: { value: string; label: string; css: string }[] = [
  { value: 'none', label: 'None', css: '#8a8f98' },
  { value: 'red', label: 'Red', css: '#d9534f' },
  { value: 'orange', label: 'Orange', css: '#e8913a' },
  { value: 'yellow', label: 'Yellow', css: '#d8c13a' },
  { value: 'green', label: 'Green', css: '#5cb85c' },
  { value: 'blue', label: 'Blue', css: '#4a90d9' },
  { value: 'purple', label: 'Purple', css: '#9b6bd3' },
];

export const LAYER_BEHAVIORS: { value: string; label: string }[] = [
  { value: 'none', label: 'Nothing' },
  { value: 'hold', label: 'Hold' },
  { value: 'loop', label: 'Loop' },
  { value: 'pingpong', label: 'Ping-pong' },
];

registerProperties([
  { owner: 'layer', path: 'locked', label: 'Locked', type: 'boolean', default: false, keyable: false, group: 'Layer' },
  {
    owner: 'layer', path: 'blend', label: 'Blend', type: 'enum', default: 'normal', keyable: false, group: 'Layer',
    options: [{ value: 'normal', label: 'Normal' }, { value: 'add', label: 'Add' }, { value: 'screen', label: 'Screen' }, { value: 'multiply', label: 'Multiply' }, { value: 'erase', label: 'Erase' }],
  },
  { owner: 'layer', path: 'colorTag', label: 'Colour tag', type: 'enum', default: 'none', keyable: false, group: 'Layer', options: LAYER_COLOR_TAGS.map(({ value, label }) => ({ value, label })) },
  { owner: 'layer', path: 'onion', label: 'Onion skin', type: 'boolean', default: true, keyable: false, group: 'Layer' },
  { owner: 'layer', path: 'persistent', label: 'Persistent', type: 'boolean', default: false, keyable: false, group: 'Layer', description: 'One drawing for the whole project; animate its strokes with keys.' },
  {
    owner: 'layer', path: 'preBehavior', label: 'Before first drawing', type: 'enum', default: 'none', keyable: false, group: 'Layer',
    description: 'What the layer shows before its first drawing (TVPaint pre-behaviour).', options: LAYER_BEHAVIORS,
  },
  {
    owner: 'layer', path: 'postBehavior', label: 'After last drawing', type: 'enum', default: 'none', keyable: false, group: 'Layer',
    description: 'What the layer shows after its last drawing ends (TVPaint post-behaviour).', options: LAYER_BEHAVIORS,
  },
  { owner: 'settings', path: 'startNumber', label: 'Start frame number', type: 'int', default: 0, min: 0, keyable: false, group: 'Project' },
]);
