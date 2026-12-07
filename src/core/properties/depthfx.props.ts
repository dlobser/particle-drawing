/**
 * Depth effects (spec "depth"). Project-wide under `settings.depth.*` (all keyable where numeric),
 * per-layer opt-out `layer.depthFx`, per-Look opt-out / focus multiplier `look.depth.*`.
 * Engine: engine/depthfx (CPU per baked sample for fog/colour/width/density/vignette/looseness,
 * per dot in the particle vertex stage for depth of field).
 */
import { markDynamic, registerProperties } from './registry';

const O = 'settings';
const RAMP = 'Depth ramp', FOG = 'Fog', COL = 'Depth colour', WD = 'Depth width / density', DOF = 'Particle focus', MISC = 'Vignette / looseness';
const LINEAR = { keys: [[0, 0], [1, 1]] };

registerProperties(markDynamic('depth', [
  { owner: O, path: 'depth.enabled', label: 'Depth effects', type: 'boolean', default: false, keyable: false, group: RAMP },
  {
    owner: O, path: 'depth.mode', label: 'Measure', type: 'enum', default: 'view', keyable: false, group: RAMP,
    options: [{ value: 'view', label: 'Along view axis' }, { value: 'radial', label: 'Radial from camera' }, { value: 'height', label: 'Height (world Y)' }],
  },
  { owner: O, path: 'depth.near', label: 'Near', type: 'number', default: 1000, min: 0, unit: 'units', keyable: true, group: RAMP },
  { owner: O, path: 'depth.far', label: 'Far', type: 'number', default: 4000, min: 0, unit: 'units', keyable: true, group: RAMP },
  { owner: O, path: 'depth.curve', label: 'Ramp curve', type: 'curve', default: LINEAR, keyable: false, group: RAMP },

  { owner: O, path: 'depth.fog.enabled', label: 'Fog', type: 'boolean', default: false, keyable: false, group: FOG },
  { owner: O, path: 'depth.fog.color', label: 'Fog colour', type: 'color', default: [0.85, 0.87, 0.9, 1], keyable: true, group: FOG },
  { owner: O, path: 'depth.fog.amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: FOG },
  { owner: O, path: 'depth.fog.curve', label: 'Amount over depth', type: 'curve', default: LINEAR, keyable: false, group: FOG },
  { owner: O, path: 'depth.fog.alphaFade', label: 'Fade to transparent', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: FOG,
    description: 'alpha *= 1 - fade(z): far lines fade out instead of to the fog colour.' },

  { owner: O, path: 'depth.color.enabled', label: 'Depth colour', type: 'boolean', default: false, keyable: false, group: COL },
  { owner: O, path: 'depth.color.near', label: 'Near tint', type: 'color', default: [1, 1, 1, 1], keyable: true, group: COL },
  { owner: O, path: 'depth.color.far', label: 'Far tint', type: 'color', default: [0.55, 0.65, 0.85, 1], keyable: true, group: COL },
  { owner: O, path: 'depth.color.tint', label: 'Tint amount', type: 'number', default: 0.5, min: 0, max: 1, keyable: true, group: COL },
  { owner: O, path: 'depth.color.hue', label: 'Hue shift (far)', type: 'number', default: 0, softMin: -180, softMax: 180, unit: '°', keyable: true, group: COL },
  { owner: O, path: 'depth.color.saturation', label: 'Saturation (far)', type: 'number', default: 1, min: 0, softMax: 2, keyable: true, group: COL },
  { owner: O, path: 'depth.color.brightness', label: 'Brightness (far)', type: 'number', default: 1, min: 0, softMax: 2, keyable: true, group: COL },
  { owner: O, path: 'depth.color.contrast', label: 'Contrast (far)', type: 'number', default: 1, min: 0, softMax: 2, keyable: true, group: COL },
  { owner: O, path: 'depth.color.opacity', label: 'Opacity (far)', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: COL },
  { owner: O, path: 'depth.color.curve', label: 'Shift over depth', type: 'curve', default: LINEAR, keyable: false, group: COL },

  { owner: O, path: 'depth.width', label: 'Width (far)', type: 'number', default: 1, min: 0, softMax: 2, keyable: true, group: WD },
  { owner: O, path: 'depth.widthCurve', label: 'Width over depth', type: 'curve', default: LINEAR, keyable: false, group: WD },
  { owner: O, path: 'depth.density', label: 'Density (far)', type: 'number', default: 1, min: 0, softMax: 2, keyable: true, group: WD },
  { owner: O, path: 'depth.densityCurve', label: 'Density over depth', type: 'curve', default: LINEAR, keyable: false, group: WD },

  { owner: O, path: 'depth.dof.enabled', label: 'Particle focus', type: 'boolean', default: false, keyable: false, group: DOF },
  { owner: O, path: 'depth.dof.aperture', label: 'Aperture', type: 'number', default: 12, min: 0, softMax: 100, unit: 'units', keyable: true, group: DOF,
    description: 'Spread amount (far side). Dots move by noise x amount x falloff, constant in pixels.' },
  { owner: O, path: 'depth.dof.nearAperture', label: 'Aperture (near side)', type: 'number', default: 12, min: 0, softMax: 100, unit: 'units', keyable: true, group: DOF },
  { owner: O, path: 'depth.dof.focusRange', label: 'Focus range', type: 'number', default: 50, min: 0, unit: 'units', keyable: true, group: DOF,
    description: 'In-focus band around the focal plane (nearRange).' },
  { owner: O, path: 'depth.dof.falloff', label: 'Falloff', type: 'number', default: 800, min: 1, unit: 'units', keyable: true, group: DOF,
    description: 'Distance from the plane where blur reaches full amount (farRange); keeps growing beyond.' },
  { owner: O, path: 'depth.dof.maxSpread', label: 'Max spread', type: 'number', default: 200, min: 0, unit: 'units', keyable: true, group: DOF },
  { owner: O, path: 'depth.dof.minJiggle', label: 'Min jiggle', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: DOF },
  { owner: O, path: 'depth.dof.focusDistance', label: 'Focus distance', type: 'number', default: 0, min: 0, unit: 'units', keyable: true, group: DOF,
    description: 'Distance from the render camera to the sharp plane, in units. 0 = the camera\'s own focus distance (the home plane, about 1575 units away in a default project). A surface\'s distance is its Depth in the Space panel.' },
  { owner: O, path: 'depth.dof.focusTarget', label: 'Focus target (node id)', type: 'string', default: '', keyable: false, group: DOF },
  {
    owner: O, path: 'depth.dof.spread', label: 'Spread', type: 'enum', default: 'sphere', keyable: false, group: DOF,
    options: [{ value: 'sphere', label: 'Sphere' }, { value: 'disc', label: 'Disc facing camera' }],
  },
  {
    owner: O, path: 'depth.dof.bokeh', label: 'Bokeh', type: 'enum', default: 'none', keyable: false, group: DOF,
    options: [{ value: 'none', label: 'None' }, { value: 'ring', label: 'Ring' }, { value: 'hexagon', label: 'Hexagon' }],
  },
  { owner: O, path: 'depth.dof.conserveInk', label: 'Conserve ink', type: 'boolean', default: false, keyable: false, group: DOF },
  { owner: O, path: 'depth.dof.sizeGrowth', label: 'Dot size growth', type: 'number', default: 0, min: 0, softMax: 2, keyable: true, group: DOF },

  { owner: O, path: 'depth.vignette', label: 'Vignette', type: 'number', default: 0, min: 0, max: 1, keyable: true, group: MISC,
    description: 'Toward the frame edge: more spread, fewer dots, dimmer.' },
  { owner: O, path: 'depth.loose.enabled', label: 'Focus sphere', type: 'boolean', default: false, keyable: false, group: MISC },
  { owner: O, path: 'depth.loose.center', label: 'Sphere centre', type: 'vec3', default: [0, 0, 0], keyable: true, group: MISC },
  { owner: O, path: 'depth.loose.radius', label: 'Sphere radius', type: 'number', default: 400, min: 0, keyable: true, group: MISC },
  { owner: O, path: 'depth.loose.edge', label: 'Edge', type: 'number', default: 200, min: 0, keyable: true, group: MISC },
  { owner: O, path: 'depth.loose.looseness', label: 'Looseness', type: 'number', default: 0, min: 0, softMax: 1, keyable: true, group: MISC },
  { owner: O, path: 'depth.loose.jitter', label: 'Jitter', type: 'number', default: 20, min: 0, unit: 'units', keyable: true, group: MISC },
  { owner: O, path: 'depth.loose.drift', label: 'Drift', type: 'number', default: 60, min: 0, unit: 'units', keyable: true, group: MISC },

  { owner: 'layer', path: 'depthFx', label: 'Depth effects', type: 'boolean', default: true, keyable: false, group: 'Depth' },
  { owner: 'look', path: 'depth.enabled', label: 'Depth effects', type: 'boolean', default: true, keyable: false, group: 'Depth' },
  { owner: 'look', path: 'depth.focus', label: 'Focus multiplier', type: 'number', default: 1, min: 0, softMax: 3, keyable: true, group: 'Depth' },
]));
