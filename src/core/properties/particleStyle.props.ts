/** Particle line style (spec section "particles"). Owner "style:particles", paths relative to the style object. */
import { registerProperties } from './registry';

const O = 'style:particles';
const BLEND = [
  { value: 'normal', label: 'Normal' },
  { value: 'add', label: 'Add' },
  { value: 'screen', label: 'Screen' },
  { value: 'multiply', label: 'Multiply' },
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
  { owner: O, path: 'thickness', label: 'Depth thickness', type: 'number', default: 0, min: 0, softMax: 100, unit: 'units', keyable: true, group: 'Cross-section' },
  { owner: O, path: 'depthScatter', label: 'Depth scatter', type: 'number', default: 0, min: 0, softMax: 4, keyable: true, group: 'Cross-section' },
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
]);
