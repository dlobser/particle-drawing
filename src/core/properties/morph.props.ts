/**
 * Morph targets (core/tween): `stroke.morph.value` blends the stroke's own shape (0) through its stored
 * targets (1, 2, ...). Keyable, so the Dope sheet, Curves, drivers and expressions all work on it.
 * Targets are added with Stroke > Morph to… / Add morph target (editor/tween).
 */
import { registerProperties } from './registry';

registerProperties([
  {
    owner: 'stroke', path: 'morph.value', label: 'Morph', type: 'number', default: 0, min: 0, softMax: 1, step: 0.01, keyable: true, group: 'Morph',
    description: '0 = this stroke, 1 = first morph target, 2 = second... (Stroke > Morph to… adds targets). Passes smoothly through middle targets.',
  },
]);
