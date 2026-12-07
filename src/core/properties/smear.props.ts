/**
 * Smear (spec "smear"). A smear is a stroke with `kind: "smear"`; its settings live under `smear.*`.
 * Channels on the smear stroke (over normalised arc length): radius, strength, load, carriedR/G/B.
 * The smear's own `reveal.head` gates the smudge (animate 0..1 to replay it).
 * Wet brush (ink strokes): `wet.*`. Bleed (Look): `bleed.*`.
 */
import { markDynamic, registerProperties } from './registry';

const G = 'Smear';
export const SMEAR_AFFECTS = ['both', 'stroke', 'particles'] as const;

registerProperties(markDynamic('smear', [
  { owner: 'stroke', path: 'smear.enabled', label: 'Smear on', type: 'boolean', default: true, keyable: false, group: G },
  { owner: 'stroke', path: 'smear.dragLength', label: 'Drag length', type: 'number', default: 120, min: 0, softMax: 600, unit: 'units', keyable: true, group: G,
    description: 'How far ink can be carried along the smear path.' },
  { owner: 'stroke', path: 'smear.strength', label: 'Strength', type: 'number', default: 1, min: 0, softMax: 2, step: 0.01, keyable: true, group: G,
    description: 'Multiplier on the stored strength channel (0.6 by default at capture).' },
  { owner: 'stroke', path: 'smear.pinch', label: 'Pinch', type: 'number', default: 1, min: 0, softMax: 3, step: 0.01, keyable: true, group: G,
    description: 'Below 1 gathers the carried ink toward the path, above 1 spreads it.' },
  { owner: 'stroke', path: 'smear.turbulence', label: 'Turbulence', type: 'number', default: 0, min: 0, softMax: 1, step: 0.01, keyable: true, group: G,
    description: 'Noise on the carry for a fluid, feathered edge.' },
  { owner: 'stroke', path: 'smear.tint', label: 'Colour carry', type: 'number', default: 1, min: 0, max: 1, step: 0.01, keyable: true, group: G,
    description: 'How much displaced ink is tinted toward the carried colour (x load x falloff).' },
  {
    owner: 'stroke', path: 'smear.falloff', label: 'Falloff', type: 'enum', default: 'smooth', keyable: false, group: G,
    options: [{ value: 'smooth', label: 'Smooth' }, { value: 'linear', label: 'Linear' }, { value: 'sharp', label: 'Sharp' }, { value: 'flat', label: 'Flat' }],
  },
  {
    owner: 'stroke', path: 'smear.affects', label: 'Affects', type: 'enum', default: 'both', keyable: false, group: G,
    options: [{ value: 'both', label: 'Stroke and particles' }, { value: 'stroke', label: 'Stroke shape' }, { value: 'particles', label: 'Particles only' }],
    description: 'Stroke shape / both: bake stage (ribbons follow). Particles only: per dot in the vertex stage.',
  },
  { owner: 'stroke', path: 'smear.targets', label: 'Targets', type: 'string', default: '', keyable: false, group: G,
    description: 'Ids of the strokes this smear touches (filled when drawn).' },
  { owner: 'stroke', path: 'smear.pickup', label: 'Pick-up', type: 'number', default: 0.3, min: 0, max: 1, keyable: false, group: G,
    description: 'Capture setting: how fast the brush took on colour.' },
  { owner: 'stroke', path: 'smear.runOut', label: 'Run out', type: 'number', default: 0.004, min: 0, softMax: 0.05, step: 0.0005, unit: '/unit', keyable: false, group: G },

  // wet brush on ordinary strokes
  { owner: 'stroke', path: 'wet.amount', label: 'Wet', type: 'number', default: 0, min: 0, max: 1, step: 0.01, keyable: true, group: 'Wet',
    description: 'How strongly the stroke shows the colour it picked up while drawing.' },

  // bleed (Look)
  { owner: 'look', path: 'bleed.amount', label: 'Bleed', type: 'number', default: 0, min: 0, softMax: 2, step: 0.01, keyable: true, group: 'Bleed',
    description: 'Ink settling: scatter widens (x line width) over the first frames after a stroke lands.' },
  { owner: 'look', path: 'bleed.frames', label: 'Bleed frames', type: 'number', default: 12, min: 1, softMax: 96, keyable: false, group: 'Bleed' },
], (d) => d.group !== 'Wet'));
