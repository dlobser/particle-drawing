/** Particle line style (spec section "particles"). Owner "style:particles", paths relative to the style object. */
import { registerProperties } from './registry';

const O = 'style:particles';
const BLEND = [
  { value: 'normal', label: 'Normal' },
  { value: 'add', label: 'Add' },
  { value: 'screen', label: 'Screen' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'erase', label: 'Erase' },
];

registerProperties([
  { owner: O, path: 'enabled', label: 'Enabled', type: 'boolean', default: true, keyable: false, group: 'Dots' },
  { owner: O, path: 'density', label: 'Density', type: 'number', default: 0.6, min: 0, softMax: 4, step: 0.01, unit: 'dots/unit²', keyable: true, group: 'Dots' },
  { owner: O, path: 'dotSize', label: 'Dot size', type: 'number', default: 1.6, min: 0.05, softMax: 24, step: 0.05, unit: 'units', keyable: true, group: 'Dots' },
  { owner: O, path: 'sizeJitter', label: 'Size jitter', type: 'number', default: 0.35, min: 0, max: 1, keyable: true, group: 'Dots' },
  { owner: O, path: 'opacity', label: 'Opacity', type: 'number', default: 0.85, min: 0, max: 1, keyable: true, group: 'Dots' },
  { owner: O, path: 'opacityJitter', label: 'Opacity jitter', type: 'number', default: 0.3, min: 0, max: 1, keyable: true, group: 'Dots' },
  { owner: O, path: 'hueJitter', label: 'Hue jitter', type: 'number', default: 0, min: 0, max: 180, unit: 'deg', keyable: true, group: 'Dots' },
  { owner: O, path: 'valueJitter', label: 'Brightness jitter', type: 'number', default: 0.08, min: 0, max: 1, keyable: true, group: 'Dots' },
  {
    owner: O, path: 'sprite', label: 'Dot shape', type: 'assetRef', default: 'soft', keyable: false, group: 'Dots',
    options: [{ value: 'soft', label: 'Soft disc' }, { value: 'hard', label: 'Hard disc' }, { value: 'square', label: 'Square' }],
  },
  { owner: O, path: 'minPixelSize', label: 'Min size on screen', type: 'number', default: 0.75, min: 0, softMax: 4, unit: 'px', keyable: false, group: 'Dots' },
  { owner: O, path: 'maxDots', label: 'Max dots per stroke', type: 'int', default: 400000, min: 1, keyable: false, group: 'Dots' },
  { owner: O, path: 'blend', label: 'Blend', type: 'enum', default: 'normal', options: BLEND, keyable: false, group: 'Dots' },

  { owner: O, path: 'profileA', label: 'Cross-section A', type: 'curveRef', default: '', keyable: false, group: 'Cross-section' },
  { owner: O, path: 'profileB', label: 'Cross-section B', type: 'curveRef', default: '', keyable: false, group: 'Cross-section' },
  { owner: O, path: 'flipProfile', label: 'Flip sides', type: 'boolean', default: false, keyable: false, group: 'Cross-section' },
  { owner: O, path: 'scatter', label: 'Scatter', type: 'number', default: 0, min: 0, softMax: 40, unit: 'units', keyable: true, group: 'Cross-section' },
  {
    owner: O, path: 'thickness', label: 'Depth thickness', type: 'number', default: 0, min: 0, softMax: 100, unit: 'units', keyable: true, group: 'Cross-section',
    description: 'Extends the line into depth (along the surface normal). With Depth shape Tube the dots fill an ellipse this deep and as wide as the line (equal to the width: a round tube); the cross-section profile then acts around the tube.',
  },
  {
    owner: O, path: 'depthScatter', label: 'Depth scatter', type: 'number', default: 0, min: 0, softMax: 4, keyable: true, group: 'Cross-section',
    description: 'Scatter into depth, as a multiple of the scatter. With Depth shape Tube the scatter cloud is round (elliptical) instead of a rectangle.',
  },
  {
    owner: O, path: 'depthShape', label: 'Depth shape', type: 'enum', default: 'tube', keyable: false, group: 'Cross-section',
    options: [{ value: 'tube', label: 'Tube (round)' }, { value: 'sheet', label: 'Sheet (flat extrusion)' }],
    description: 'How depth thickness and depth scatter extend the line: Tube gives a round cross-section, Sheet the older flat band extruded in depth.',
  },
  { owner: O, path: 'alongJitter', label: 'Along-line jitter', type: 'number', default: 0, min: 0, softMax: 20, unit: 'units', keyable: true, group: 'Cross-section' },

  {
    owner: O, path: 'grain.mode', label: 'Grain', type: 'enum', default: 'hold', keyable: false, group: 'Grain',
    options: [
      { value: 'hold', label: 'Hold' },
      { value: 'flow', label: 'Flow' },
      { value: 'boil', label: 'Boil' },
      { value: 'loop', label: 'Loop' },
    ],
  },
  { owner: O, path: 'grain.amount', label: 'Amount', type: 'number', default: 1, min: 0, softMax: 4, keyable: true, group: 'Grain' },
  { owner: O, path: 'grain.frequency', label: 'Frequency', type: 'number', default: 0.05, min: 0, softMax: 1, step: 0.005, unit: '/unit', keyable: true, group: 'Grain' },
  { owner: O, path: 'grain.speed', label: 'Speed', type: 'number', default: 1, min: 0, softMax: 10, unit: '/s', keyable: true, group: 'Grain' },
  { owner: O, path: 'grain.hold', label: 'Hold frames', type: 'int', default: 2, min: 1, max: 48, keyable: false, group: 'Grain' },
  { owner: O, path: 'grain.loopFrames', label: 'Loop frames', type: 'int', default: 48, min: 2, max: 10000, keyable: false, group: 'Grain' },
  { owner: O, path: 'grain.reroll', label: 'Re-roll placement on boil', type: 'boolean', default: true, keyable: false, group: 'Grain' },
  {
    owner: O, path: 'grain.space', label: 'Noise space', type: 'enum', default: 'line', keyable: false, group: 'Grain',
    options: [{ value: 'line', label: 'Line (travels with it)' }, { value: 'world', label: 'World (line moves through it)' }],
  },

  // spec "Dot shape, size, alignment and colour"
  { owner: O, path: 'atlas.cols', label: 'Atlas columns', type: 'int', default: 1, min: 1, max: 16, keyable: false, group: 'Shape' },
  { owner: O, path: 'atlas.rows', label: 'Atlas rows', type: 'int', default: 1, min: 1, max: 16, keyable: false, group: 'Shape' },
  {
    owner: O, path: 'atlas.mode', label: 'Atlas cells', type: 'enum', default: 'random', keyable: false, group: 'Shape',
    options: [{ value: 'random', label: 'Random per dot' }, { value: 'flipbook', label: 'Flipbook' }],
  },
  { owner: O, path: 'atlas.fps', label: 'Flipbook rate', type: 'number', default: 12, min: 0, softMax: 60, unit: 'cells/s', keyable: true, group: 'Shape' },
  { owner: O, path: 'sizeAcross', label: 'Size across width', type: 'curveRef', default: '', keyable: false, group: 'Shape', description: 'Dot size multiplier from the left edge (0) to the right edge (1).' },
  {
    owner: O, path: 'facing', label: 'Facing', type: 'enum', default: 'camera', keyable: false, group: 'Shape',
    options: [{ value: 'camera', label: 'Face camera' }, { value: 'surface', label: 'Flat on surface' }],
  },
  {
    owner: O, path: 'rotation.mode', label: 'Rotation', type: 'enum', default: 'fixed', keyable: false, group: 'Shape',
    options: [{ value: 'fixed', label: 'Fixed angle' }, { value: 'random', label: 'Random per dot' }, { value: 'aligned', label: 'Aligned to line' }],
  },
  { owner: O, path: 'rotation.angle', label: 'Angle / offset', type: 'number', default: 0, min: -360, max: 360, unit: 'deg', keyable: true, group: 'Shape' },
  { owner: O, path: 'rotation.random', label: 'Random range', type: 'number', default: 360, min: 0, max: 360, unit: 'deg', keyable: true, group: 'Shape' },
  { owner: O, path: 'stretch.along', label: 'Stretch along', type: 'number', default: 1, min: 0.05, softMax: 20, keyable: true, group: 'Shape' },
  { owner: O, path: 'stretch.across', label: 'Stretch across', type: 'number', default: 1, min: 0.05, softMax: 20, keyable: true, group: 'Shape' },

  { owner: O, path: 'satJitter', label: 'Saturation jitter', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: 'Colour' },
  { owner: O, path: 'gradient.amount', label: 'Gradient across width', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: 'Colour' },
  { owner: O, path: 'gradient.left', label: 'Left edge colour', type: 'color', default: [1, 0.3, 0.1, 1], keyable: true, group: 'Colour' },
  { owner: O, path: 'gradient.right', label: 'Right edge colour', type: 'color', default: [0.1, 0.3, 1, 1], keyable: true, group: 'Colour' },
  // Ends and corners: the dot band ends in a half disc of its own half width (+ scatter) at the line's ends, at the
  // draw-on head and tail and at dash ends, and corners get a round fan instead of a notch (styles/particleEnds.ts)
  {
    owner: O, path: 'cap', label: 'Ends', type: 'enum', default: 'flat', keyable: false, group: 'Ends and corners',
    options: [{ value: 'round', label: 'Round' }, { value: 'flat', label: 'Flat (cut off)' }, { value: 'tapered', label: 'Tapered point' }],
    description: 'Shape of the dot band at the ends of the line, of the visible part while it draws on, and of dashes.',
  },
  {
    owner: O, path: 'join', label: 'Corners', type: 'enum', default: 'sharp', keyable: false, group: 'Ends and corners',
    options: [{ value: 'round', label: 'Round' }, { value: 'sharp', label: 'Sharp (notched)' }],
    description: 'Round fills the outside of a hard corner with a fan of dots and removes the doubled dots inside it.',
  },
  {
    owner: O, path: 'dashCap', label: 'Dash ends', type: 'enum', default: 'flat', keyable: false, group: 'Ends and corners',
    options: [{ value: 'round', label: 'Like the ends' }, { value: 'flat', label: 'Flat' }],
  },

  { owner: O, path: 'conserveInk', label: 'Conserve ink', type: 'boolean', default: false, keyable: false, group: 'Colour', description: 'Lower opacity as dots scatter so total ink stays constant.' },
]);
