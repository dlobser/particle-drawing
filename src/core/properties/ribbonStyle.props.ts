/** Ribbon line style (spec section "ribbons"). Owner "style:ribbon", paths relative to the style object. */
import { registerProperties } from './registry';

const O = 'style:ribbon';
const CAPS = [
  { value: 'butt', label: 'Butt' },
  { value: 'round', label: 'Round' },
  { value: 'square', label: 'Square' },
  { value: 'tapered', label: 'Tapered' },
];

registerProperties([
  { owner: O, path: 'enabled', label: 'Enabled', type: 'boolean', default: true, keyable: false, group: 'Ribbon' },
  { owner: O, path: 'widthScale', label: 'Width scale', type: 'number', default: 1, min: 0, softMax: 4, keyable: true, group: 'Ribbon' },
  { owner: O, path: 'opacity', label: 'Opacity', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: 'Ribbon' },
  {
    owner: O, path: 'blend', label: 'Blend', type: 'enum', default: 'normal', keyable: false, group: 'Ribbon',
    options: [{ value: 'normal', label: 'Normal' }, { value: 'add', label: 'Add' }, { value: 'screen', label: 'Screen' }, { value: 'multiply', label: 'Multiply' }, { value: 'erase', label: 'Erase' }],
  },
  {
    owner: O, path: 'facing', label: 'Facing', type: 'enum', default: 'surface', keyable: false, group: 'Ribbon',
    options: [{ value: 'surface', label: 'Flat on surface' }, { value: 'camera', label: 'Face camera' }],
  },

  {
    owner: O, path: 'tess.mode', label: 'Tessellation', type: 'enum', default: 'adaptive', keyable: false, group: 'Geometry',
    options: [{ value: 'adaptive', label: 'Adaptive (pixel tolerance)' }, { value: 'perSpan', label: 'Per span' }, { value: 'spacing', label: 'Spacing' }],
  },
  { owner: O, path: 'tess.tolerance', label: 'Tolerance', type: 'number', default: 0.35, min: 0.02, softMax: 20, unit: 'px', keyable: true, group: 'Geometry' },
  { owner: O, path: 'tess.perSpan', label: 'Pieces per span', type: 'int', default: 8, min: 0, max: 256, keyable: false, group: 'Geometry', description: '0 = straight lines between curve points.' },
  { owner: O, path: 'tess.spacing', label: 'Piece length', type: 'number', default: 4, min: 0.05, softMax: 200, unit: 'units', keyable: true, group: 'Geometry' },
  {
    owner: O, path: 'join', label: 'Joins', type: 'enum', default: 'round', keyable: false, group: 'Geometry',
    options: [{ value: 'miter', label: 'Miter' }, { value: 'round', label: 'Round' }, { value: 'bevel', label: 'Bevel' }],
  },
  { owner: O, path: 'miterLimit', label: 'Miter limit', type: 'number', default: 4, min: 1, softMax: 20, keyable: false, group: 'Geometry' },
  { owner: O, path: 'capStart', label: 'Start cap', type: 'enum', default: 'round', keyable: false, group: 'Geometry', options: CAPS },
  { owner: O, path: 'capEnd', label: 'End cap', type: 'enum', default: 'round', keyable: false, group: 'Geometry', options: CAPS },
  { owner: O, path: 'wobble', label: 'Wobble', type: 'number', default: 0, min: 0, softMax: 4, keyable: true, group: 'Geometry', description: 'Sideways wobble of the strip from the scatter x jitter channels (pen speed by default), like the particle line scatter.' },
  {
    owner: O, path: 'depth', label: 'Tube depth', type: 'number', default: 0, min: 0, softMax: 2, step: 0.01, unit: 'x width', keyable: true, group: 'Geometry',
    description: 'Extends the ribbon into depth (along the surface normal) as a tube: 0 = flat ribbon, 1 = a round tube as deep as it is wide. Follows the width (pressure, tapers). Tubes end in flat caps.',
  },
  { owner: O, path: 'sides', label: 'Tube sides', type: 'int', default: 12, min: 3, max: 64, keyable: false, group: 'Geometry', description: 'Sides around a tube (times Ribbon detail and the render quality).' },
  { owner: O, path: 'taper', label: 'Taper length', type: 'number', default: 2, min: 0, softMax: 20, unit: 'x width', keyable: true, group: 'Geometry' },

  { owner: O, path: 'texture', label: 'Texture', type: 'assetRef', default: '', keyable: false, group: 'Texture', options: [{ value: '', label: 'None (solid)' }] },
  {
    owner: O, path: 'tiling', label: 'Tiling', type: 'enum', default: 'even', keyable: false, group: 'Texture',
    options: [
      { value: 'even', label: 'Even' },
      { value: 'widthRelative', label: 'Even, width-relative' },
      { value: 'byPoints', label: 'By points' },
      { value: 'stretch', label: 'Stretch' },
      { value: 'headLocked', label: 'Head-locked' },
    ],
  },
  { owner: O, path: 'tileLength', label: 'Tile length', type: 'number', default: 100, min: 0.1, softMax: 2000, unit: 'units', keyable: true, group: 'Texture' },
  { owner: O, path: 'tileScale', label: 'Tile scale (width-relative)', type: 'number', default: 1, min: 0.01, softMax: 20, keyable: true, group: 'Texture' },
  { owner: O, path: 'pointsPerTile', label: 'Points per tile', type: 'number', default: 1, min: 0.05, softMax: 32, keyable: false, group: 'Texture' },
  { owner: O, path: 'uOffset', label: 'U offset', type: 'number', default: 0, softMin: -10, softMax: 10, unit: 'tiles', keyable: true, group: 'Texture' },
  { owner: O, path: 'uScroll', label: 'Scroll speed', type: 'number', default: 0, softMin: -10, softMax: 10, unit: 'tiles/s', keyable: true, group: 'Texture' },
  { owner: O, path: 'vMirror', label: 'Mirror across', type: 'boolean', default: false, keyable: false, group: 'Texture' },
  { owner: O, path: 'sliceStart', label: 'Start cap slice', type: 'number', default: 0, min: 0, max: 1, step: 0.01, keyable: false, group: 'Texture', description: 'Fraction of the texture (along U) used once at the start.' },
  { owner: O, path: 'sliceEnd', label: 'End cap slice', type: 'number', default: 1, min: 0, max: 1, step: 0.01, keyable: false, group: 'Texture', description: 'Texture U where the end cap region begins (1 = no end cap).' },
  { owner: O, path: 'flipbook.cols', label: 'Flipbook columns', type: 'int', default: 1, min: 1, max: 16, keyable: false, group: 'Texture' },
  { owner: O, path: 'flipbook.rows', label: 'Flipbook rows', type: 'int', default: 1, min: 1, max: 16, keyable: false, group: 'Texture' },
  { owner: O, path: 'flipbook.fps', label: 'Flipbook rate', type: 'number', default: 12, min: 0, softMax: 60, unit: 'frames/s', keyable: true, group: 'Texture' },
  {
    owner: O, path: 'filter', label: 'Filtering', type: 'enum', default: 'linear', keyable: false, group: 'Texture',
    options: [{ value: 'linear', label: 'Linear + mipmaps' }, { value: 'nearest', label: 'Nearest (crisp pixels)' }],
  },
  { owner: O, path: 'dashSoftness', label: 'Dash end softness', type: 'number', default: 0, min: 0, softMax: 50, unit: 'units', keyable: true, group: 'Texture' },
  { owner: O, path: 'dashRestart', label: 'Restart texture per dash', type: 'boolean', default: false, keyable: false, group: 'Texture' },

  { owner: 'settings', path: 'ribbon.detail', label: 'Ribbon detail', type: 'number', default: 1, min: 0.1, max: 4, step: 0.05, keyable: true, group: 'Viewport', description: 'Global tessellation multiplier: higher is smoother.' },
]);
