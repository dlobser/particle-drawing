/**
 * Feedback trails per layer (spec "echo" > Feedback): out(f) = layer(f) OVER warp(out(f-1)) * decay.
 * Stored on `layer.feedback`; evaluated by engine/feedback/feedback.ts (see ARCHITECTURE.md for
 * the wiring status).
 */
import { markDynamic, registerProperties, type PropertyDef } from './registry';

const p = (path: string, label: string, type: PropertyDef['type'], def: unknown, extra: Partial<PropertyDef> = {}): PropertyDef =>
  ({ owner: 'layer', path: `feedback.${path}`, label, type, default: def, keyable: type === 'number' || type === 'color', group: 'Feedback trail', ...extra });

registerProperties(markDynamic('feedback', [
  p('enabled', 'Feedback trail', 'boolean', false, { keyable: false }),
  p('decay', 'Decay', 'number', 0.9, { min: 0, max: 1, step: 0.01 }),
  p('zoom', 'Zoom', 'number', 1.0, { softMin: 0.9, softMax: 1.1, step: 0.001 }),
  p('rotate', 'Rotate', 'number', 0, { unit: '°/fr', softMin: -5, softMax: 5 }),
  p('shiftX', 'Shift X', 'number', 0, { softMin: -0.02, softMax: 0.02, step: 0.001 }),
  p('shiftY', 'Shift Y', 'number', 0, { softMin: -0.02, softMax: 0.02, step: 0.001 }),
  p('blur', 'Blur', 'number', 0, { min: 0, softMax: 4, unit: 'px' }),
  p('tint', 'Tint per pass', 'color', [1, 1, 1, 1]),
  p('forceWarp', 'Force warp', 'number', 0, { softMin: 0, softMax: 2, description: 'Displacement from the scene forces, projected to the screen' }),
  p('preRoll', 'Pre-roll', 'int', 0, { min: 0, softMax: 120, unit: 'fr', keyable: false }),
]));
