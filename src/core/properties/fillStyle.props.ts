/**
 * Fill render style (engine/styles/fill.style.ts), owner "style:fill": what a fill's Look draws inside
 * the fill's area. Only fills (core/fill.ts) draw fill styles; several can stack (a solid base with
 * scattered dots on top). Fill object fields (owner "fill", path prefix "fill.") are below.
 */
import { registerProperties } from './registry';

const O = 'style:fill';

registerProperties([
  { owner: O, path: 'enabled', label: 'Enabled', type: 'boolean', default: true, keyable: false, group: 'Fill' },
  {
    owner: O, path: 'mode', label: 'Fill with', type: 'enum', default: 'solid', keyable: false, group: 'Fill',
    options: [{ value: 'solid', label: 'Solid colour' }, { value: 'texture', label: 'Image texture' }, { value: 'particles', label: 'Scattered particles' }],
  },
  { owner: O, path: 'opacity', label: 'Opacity', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: 'Fill' },
  {
    owner: O, path: 'colorMode', label: 'Colour from', type: 'enum', default: 'fill', keyable: false, group: 'Fill',
    options: [{ value: 'fill', label: 'The fill (its colour)' }, { value: 'style', label: 'This style' }],
    description: 'The fill object\'s colour (Fill panel, keyable per fill) or the colour below (shared by every fill with this Look).',
  },
  { owner: O, path: 'color', label: 'Style colour', type: 'color', default: [1, 1, 1, 1], keyable: true, group: 'Fill' },
  {
    owner: O, path: 'blend', label: 'Blend', type: 'enum', default: 'normal', keyable: false, group: 'Fill',
    options: [{ value: 'normal', label: 'Normal' }, { value: 'add', label: 'Add' }, { value: 'screen', label: 'Screen' }, { value: 'multiply', label: 'Multiply' }, { value: 'erase', label: 'Erase' }],
  },

  { owner: O, path: 'texture', label: 'Texture', type: 'assetRef', default: '', keyable: false, group: 'Texture', options: [{ value: '', label: 'None' }] },
  { owner: O, path: 'textureScale', label: 'Tile size', type: 'number', default: 256, min: 1, softMax: 2000, keyable: true, group: 'Texture', description: 'Width of one texture tile in units (px on the home plane).' },
  { owner: O, path: 'textureRotation', label: 'Rotation', type: 'number', default: 0, softMin: -180, softMax: 180, keyable: true, group: 'Texture', description: 'Degrees.' },
  { owner: O, path: 'textureOffsetX', label: 'Offset X', type: 'number', default: 0, keyable: true, group: 'Texture' },
  { owner: O, path: 'textureOffsetY', label: 'Offset Y', type: 'number', default: 0, keyable: true, group: 'Texture' },
  { owner: O, path: 'textureTint', label: 'Tint with colour', type: 'boolean', default: false, keyable: false, group: 'Texture', description: 'Multiply the texture by the fill colour (off: the image as it is, with the colour\'s alpha).' },

  { owner: O, path: 'density', label: 'Density', type: 'number', default: 4, min: 0.01, softMax: 50, keyable: false, group: 'Particles', description: 'Dots per 10 x 10 units.' },
  { owner: O, path: 'dotSize', label: 'Dot size', type: 'number', default: 4, min: 0, softMax: 40, keyable: true, group: 'Particles', description: 'Units.' },
  { owner: O, path: 'sizeJitter', label: 'Size jitter', type: 'number', default: 0.3, min: 0, max: 1, keyable: true, group: 'Particles' },
  { owner: O, path: 'jitter', label: 'Position jitter', type: 'number', default: 1, min: 0, max: 1, keyable: false, group: 'Particles', description: '0 = an even hexagonal grid, 1 = scattered.' },
  { owner: O, path: 'opacityJitter', label: 'Opacity jitter', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: 'Particles' },
  { owner: O, path: 'boil', label: 'Boil', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: 'Particles', description: 'Dots move a little every frame (0 = hold still).' },
  { owner: O, path: 'seed', label: 'Seed', type: 'int', default: 0, min: 0, keyable: false, group: 'Particles' },
  { owner: O, path: 'sprite', label: 'Sprite', type: 'assetRef', default: 'soft', keyable: false, group: 'Particles', options: [{ value: 'soft', label: 'Soft' }, { value: 'hard', label: 'Hard' }, { value: 'square', label: 'Square' }] },
  { owner: O, path: 'randomRotation', label: 'Random rotation', type: 'boolean', default: true, keyable: false, group: 'Particles' },
  { owner: O, path: 'maxDots', label: 'Max dots', type: 'int', default: 200000, min: 100, max: 2000000, keyable: false, group: 'Particles' },
]);

// The fill object itself (a stroke with kind 'fill'): <PropertyList target={id} owner="fill" pathPrefix="fill." />
registerProperties([
  {
    owner: 'fill', path: 'order', label: 'Draw', type: 'enum', default: 'below', keyable: false, group: 'Fill',
    options: [{ value: 'below', label: 'Below its first outline' }, { value: 'above', label: 'Above its outlines' }],
  },
  {
    owner: 'fill', path: 'rule', label: 'Rule', type: 'enum', default: 'evenodd', keyable: false, group: 'Fill',
    options: [{ value: 'evenodd', label: 'Even-odd (inner outlines are holes)' }, { value: 'nonzero', label: 'Non-zero (by direction)' }],
  },
]);
