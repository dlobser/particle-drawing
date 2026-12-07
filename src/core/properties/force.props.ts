/**
 * Force node properties (spec "forces"): common settings (strength, falloff, target, timing, space)
 * plus every kind's own parameters (group "Kind"; the Forces panel shows only the active kind's,
 * see KIND_PARAMS in engine/forces/record.ts), follow (ride a line's head or the brush), and the
 * per-object overrides on strokes, groups, surfaces and layers. All numbers are keyable.
 */
import { markDynamic, registerProperties, type PropertyDef } from './registry';

const opts = (...v: [string, string][]) => v.map(([value, label]) => ({ value, label }));
const F = 'node:force';
const num = (path: string, label: string, def: number, extra: Partial<PropertyDef> = {}): PropertyDef =>
  ({ owner: F, path, label, type: 'number', default: def, keyable: true, group: 'Kind', ...extra });

export const FORCE_KIND_OPTIONS = opts(
  ['gravity', 'Gravity point'], ['field', 'Vector field'], ['swirl', 'Swirl'], ['noise', 'Noise'], ['wave', 'Wave'],
  ['cymatics', 'Cymatics plate'], ['tornado', 'Tornado'], ['torus', 'Torus'], ['shell', 'Shell'], ['lineAttract', 'Line attract'],
  ['twistString', 'Twist string'], ['burst', 'Burst'], ['cone', 'Cone push'], ['recall', 'Recall'], ['freeze', 'Freeze'],
  ['wind', 'Wind'], ['drift', 'Drift'], ['followPath', 'Follow path'], ['attractShape', 'Attract to shape'],
  ['bend', 'Bend'], ['twist', 'Twist'], ['taper', 'Taper'], ['lattice', 'Lattice (later)'], ['collide', 'Collide (later)'], ['audio', 'Audio (later)'],
);

const CHANNELS = opts(['none', 'None'], ['width', 'Width'], ['opacity', 'Opacity'], ['scatter', 'Scatter'], ['density', 'Density'],
  ['dotSize', 'Dot size'], ['pressure', 'Pressure (raw)'], ['speed', 'Speed (raw)'], ['user1', 'User 1'], ['user2', 'User 2'], ['user3', 'User 3'], ['user4', 'User 4']);
const TARGETS = opts(['strokes', 'Strokes (bend the line)'], ['particles', 'Particles (move dots)'], ['both', 'Both']);
const OVERRIDE = opts(['inherit', 'As each force says'], ['strokes', 'Strokes only'], ['particles', 'Particles only'], ['both', 'Both'], ['none', 'No forces']);

registerProperties(markDynamic('forces', [
  { owner: F, path: 'kind', label: 'Type', type: 'enum', default: 'wave', options: FORCE_KIND_OPTIONS, keyable: false, group: 'Force' },
  { owner: F, path: 'enabled', label: 'Enabled', type: 'boolean', default: true, keyable: true, group: 'Force' },
  { owner: F, path: 'strength', label: 'Strength', type: 'number', default: 12, softMin: -200, softMax: 200, keyable: true, group: 'Force', description: 'Signed: negative reverses. Units, degrees (swirl/bend/twist) or 0..1 (recall, attract to shape).' },

  { owner: F, path: 'shape', label: 'Falloff shape', type: 'enum', default: 'sphere', keyable: false, group: 'Falloff',
    options: opts(['sphere', 'Sphere'], ['infinite', 'Infinite'], ['slab', 'Plane slab'], ['cylinder', 'Cylinder'], ['box', 'Box']) },
  { owner: F, path: 'radius', label: 'Radius', type: 'number', default: 600, min: 0.001, softMax: 3000, keyable: true, group: 'Falloff' },
  { owner: F, path: 'falloff', label: 'Falloff', type: 'enum', default: 'smooth', keyable: false, group: 'Falloff',
    options: opts(['none', 'None'], ['linear', 'Linear'], ['smooth', 'Smooth'], ['invSquare', 'Inverse square'], ['shell', 'Shell'], ['custom', 'Custom curve']) },
  { owner: F, path: 'falloffCurve', label: 'Curve', type: 'curve', default: { keys: [[0, 1], [1, 0]] }, keyable: false, group: 'Falloff' },
  { owner: F, path: 'core', label: 'Core', type: 'number', default: 20, min: 0.001, softMax: 500, keyable: true, group: 'Falloff', description: 'Minimum distance for inverse-distance maths.' },

  { owner: F, path: 'target', label: 'Target', type: 'enum', default: 'both', options: TARGETS, keyable: false, group: 'Target' },
  { owner: F, path: 'strokeMul', label: 'Stroke amount', type: 'number', default: 1, softMin: 0, softMax: 2, keyable: true, group: 'Target' },
  { owner: F, path: 'particleMul', label: 'Particle amount', type: 'number', default: 1, softMin: 0, softMax: 2, keyable: true, group: 'Target' },
  { owner: F, path: 'space', label: 'Space', type: 'enum', default: 'world', options: opts(['world', 'World'], ['surface', "Stroke's surface"]), keyable: false, group: 'Target' },
  { owner: F, path: 'maxOffset', label: 'Max offset', type: 'number', default: 0, min: 0, softMax: 1000, keyable: true, group: 'Target', description: '0 = no clamp' },
  { owner: F, path: 'channel', label: 'Channel link', type: 'enum', default: 'none', options: CHANNELS, keyable: false, group: 'Target' },
  { owner: F, path: 'affects.mode', label: 'Affects', type: 'enum', default: 'all', keyable: false, group: 'Target',
    options: opts(['all', 'All in reach'], ['include', 'Only listed'], ['exclude', 'All except listed']) },

  { owner: F, path: 'timing', label: 'Timing', type: 'enum', default: 'afterDrawn', keyable: false, group: 'Timing',
    options: opts(['origin', 'From origin'], ['afterDrawn', 'After drawn'], ['travel', 'Age as travel']) },
  { owner: F, path: 'delay', label: 'Delay', type: 'number', default: 0, min: 0, softMax: 10, unit: 's', keyable: true, group: 'Timing' },
  { owner: F, path: 'rise', label: 'Rise', type: 'number', default: 1, min: 0, softMax: 10, unit: 's', keyable: true, group: 'Timing' },

  // kind parameters (group "Kind")
  num('power', 'Power', 0, { min: 0, softMax: 3 }),
  { owner: F, path: 'overshoot', label: 'Overshoot', type: 'boolean', default: false, keyable: false, group: 'Kind' },
  { owner: F, path: 'field', label: 'Field', type: 'string', default: '', keyable: false, group: 'Kind' },
  { owner: F, path: 'fieldB', label: 'Field B', type: 'string', default: '', keyable: false, group: 'Kind' },
  num('fieldBlend', 'Blend A-B', 0, { min: 0, max: 1 }),
  num('scrollX', 'Scroll X', 0, { unit: 'u/s' }),
  num('scrollY', 'Scroll Y', 0, { unit: 'u/s' }),
  num('fieldRotate', 'Rotate', 0, { unit: '°/s' }),
  num('steps', 'Steps', 8, { type: 'int', min: 1, max: 32 }),
  num('twist', 'Twist', 0, { softMin: -5, softMax: 5 }),
  num('inward', 'Inward', 0, { softMin: -200, softMax: 200 }),
  num('angularSpeed', 'Angular speed', 0, { unit: '°/s', softMin: -360, softMax: 360 }),
  num('frequency', 'Frequency', 0.01, { min: 0, softMax: 0.1, step: 0.001 }),
  num('speed', 'Speed', 0.5, { softMin: -5, softMax: 5 }),
  num('octaves', 'Octaves', 2, { type: 'int', min: 1, max: 6 }),
  num('roughness', 'Roughness', 0.5, { min: 0, max: 1 }),
  { owner: F, path: 'noiseType', label: 'Noise', type: 'enum', default: 'curl', keyable: false, group: 'Kind', options: opts(['curl', 'Curl (smooth flow)'], ['simplex', 'Simplex (rough)']) },
  num('seed', 'Seed', 1, { type: 'int', min: 0, keyable: false }),
  num('wavelength', 'Wavelength', 120, { min: 0.01, softMax: 1000 }),
  num('phase', 'Phase', 0, { unit: '°' }),
  { owner: F, path: 'waveDir', label: 'Direction', type: 'enum', default: 'radial', keyable: false, group: 'Kind',
    options: opts(['radial', 'Radial'], ['normal', 'Along surface normal'], ['axis', 'Fixed axis (Z)'], ['tangent', 'Along the line']) },
  { owner: F, path: 'waveShape', label: 'Source', type: 'enum', default: 'point', keyable: false, group: 'Kind',
    options: opts(['point', 'Point (rings)'], ['line', 'Line (X axis)'], ['plane', 'Plane (travels along X)']) },
  num('pulse', 'Pulse', 0, { min: 0, softMax: 5, unit: 'Hz', description: 'Standing oscillation: amplitude x cos(2 pi pulse t)' }),
  num('modeN', 'n', 3, { min: 1, softMax: 12 }),
  num('modeM', 'm', 5, { min: 1, softMax: 12 }),
  num('plateSize', 'Plate size', 1000, { min: 1 }),
  num('height', 'Column height', 400, { min: 0.01 }),
  num('ringRadius', 'Ring radius', 200, { min: 0 }),
  num('shimmer', 'Shimmer', 0, { softMax: 50 }),
  num('lobes', 'Lobes', 6, { min: 0, softMax: 24 }),
  num('shellRadius', 'Shell radius', 300, { min: 0 }),
  num('segLength', 'Segment length', 400, { min: 0 }),
  { owner: F, path: 'pathStroke', label: 'Stroke', type: 'string', default: '', keyable: false, group: 'Kind', description: 'Stroke id (line attract to a stroke, follow path, attract to shape)' },
  num('triggerFrame', 'Trigger frame', 0),
  num('rate', 'Kick rate', 4, { min: 0, softMax: 20 }),
  num('decay', 'Return rate', 0, { min: 0, softMax: 10 }),
  num('coneAngle', 'Cone angle', 30, { min: 0.1, max: 179, unit: '°' }),
  num('softness', 'Edge softness', 0.3, { min: 0, max: 1 }),
  num('freezeFrame', 'Freeze at frame', 0),
  num('gust', 'Gusts', 0.5, { min: 0, softMax: 2 }),
  num('gustFreq', 'Gust frequency', 0.5, { min: 0, softMax: 5 }),
  num('focusRadius', 'Focus radius', 200, { min: 0 }),

  // follow: ride a line's draw-on head or the brush (spec "Forces that ride the brush")
  { owner: F, path: 'follow.stroke', label: 'Carrier', type: 'string', default: '', keyable: false, group: 'Follow', description: 'Stroke id, or "brush"' },
  { owner: F, path: 'follow.at', label: 'At', type: 'enum', default: 'head', keyable: false, group: 'Follow', options: opts(['head', 'Head'], ['tail', 'Tail'], ['u', 'Fixed place (u)']) },
  { owner: F, path: 'follow.u', label: 'u', type: 'number', default: 0.5, min: 0, max: 1, keyable: true, group: 'Follow' },
  { owner: F, path: 'follow.offset', label: 'Offset (t, s, n)', type: 'vec3', default: [0, 0, 0], keyable: true, group: 'Follow' },
  { owner: F, path: 'follow.orient', label: 'Orient to line', type: 'boolean', default: true, keyable: false, group: 'Follow' },
  { owner: F, path: 'follow.linger', label: 'Linger', type: 'number', default: 0, min: 0, softMax: 5, unit: 's', keyable: true, group: 'Follow' },
  { owner: F, path: 'follow.whenHidden', label: 'When hidden', type: 'enum', default: 'off', keyable: false, group: 'Follow', options: opts(['off', 'Off'], ['on', 'On']) },
  { owner: F, path: 'follow.strengthLink', label: 'Strength from', type: 'enum', default: 'none', options: CHANNELS, keyable: false, group: 'Follow' },
  { owner: F, path: 'follow.radiusLink', label: 'Radius from', type: 'enum', default: 'none', options: CHANNELS, keyable: false, group: 'Follow' },
  { owner: F, path: 'follow.includeCarrier', label: 'Affect carrier', type: 'boolean', default: false, keyable: false, group: 'Follow' },

  // per-object target override (spec: "an override per stroke, group or layer")
  { owner: 'stroke', path: 'forceTarget', label: 'Forces act on', type: 'enum', default: 'inherit', options: OVERRIDE, keyable: false, group: 'Forces' },
  { owner: 'node:group', path: 'forceTarget', label: 'Forces act on', type: 'enum', default: 'inherit', options: OVERRIDE, keyable: false, group: 'Forces' },
  { owner: 'node:surface', path: 'forceTarget', label: 'Forces act on', type: 'enum', default: 'inherit', options: OVERRIDE, keyable: false, group: 'Forces' },
  { owner: 'layer', path: 'forceTarget', label: 'Forces act on', type: 'enum', default: 'inherit', options: OVERRIDE, keyable: false, group: 'Forces' },
]));
