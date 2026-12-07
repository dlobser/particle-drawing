/**
 * Fluid effect (spec "forces" > Fluid): settings on the fluid node (owner "node:fluid") and the
 * emitter / wall marking on strokes (`stroke.fluid.*`). Emitter strength and viscosity (and a few
 * other numbers) are keyable; keyed values are sampled per frame while the sim runs.
 */
import { markDynamic, registerProperties, type PropertyDef } from './registry';

const opts = (...v: [string, string][]) => v.map(([value, label]) => ({ value, label }));
const F = 'node:fluid';
const p = (path: string, label: string, type: PropertyDef['type'], def: unknown, group: string, extra: Partial<PropertyDef> = {}): PropertyDef =>
  ({ owner: F, path, label, type, default: def, keyable: false, group, ...extra });

export const FLUID_BOUNDARIES = opts(['closed', 'Closed box'], ['open', 'Open'], ['wrap', 'Wrap']);

registerProperties(markDynamic('fluid', [
  // effect (like any force)
  p('enabled', 'Enabled', 'boolean', true, 'Effect', { keyable: true }),
  p('target', 'Target', 'enum', 'both', 'Effect', { options: opts(['strokes', 'Strokes (bend the line)'], ['particles', 'Particles (move dots)'], ['both', 'Both']) }),
  p('strength', 'Strength', 'number', 1, 'Effect', { softMin: 0, softMax: 2, keyable: true, description: '1 = ink goes exactly where the flow carries it.' }),
  p('strokeMul', 'Stroke amount', 'number', 1, 'Effect', { softMin: 0, softMax: 2, keyable: true }),
  p('particleMul', 'Particle amount', 'number', 1, 'Effect', { softMin: 0, softMax: 2, keyable: true }),
  p('particleSpread', 'Particle spread', 'number', 0.5, 'Effect', { min: 0, max: 1, step: 0.01, keyable: true, description: 'Particles target: each dot is carried a different fraction of the way (0 = all dots move together like the line, 1 = from not at all to all the way), so the line smears out along the flow.' }),
  p('particleDiffuse', 'Particle diffusion', 'number', 0.2, 'Effect', { min: 0, softMax: 1, step: 0.01, keyable: true, description: 'Particles target: each dot also strays sideways by this fraction of how far it has been carried, so the ink breaks up into a cloud.' }),
  p('falloff', 'Edge falloff', 'enum', 'smooth', 'Effect', { options: opts(['none', 'None'], ['linear', 'Linear'], ['smooth', 'Smooth']) }),
  p('falloffWidth', 'Falloff width', 'number', 0.1, 'Effect', { min: 0, max: 0.5, description: 'Fraction of the domain over which the effect fades out at its edges.' }),
  p('timing', 'Timing', 'enum', 'afterDrawn', 'Effect', { options: opts(['origin', 'Present from the start'], ['afterDrawn', 'After drawn (lands, then drifts)']) }),
  p('affects.mode', 'Affects', 'enum', 'all', 'Effect', { options: opts(['all', 'All in reach'], ['include', 'Only listed'], ['exclude', 'All except listed']) }),
  p('carryMarked', 'Carry emitters/walls', 'boolean', false, 'Effect', { description: 'Also move strokes marked as emitters or walls.' }),

  // solver
  p('resolution', 'Resolution', 'int', 256, 'Solver', { min: 16, max: 1024, description: 'Cells along the longer side of the domain.' }),
  p('viscosity', 'Viscosity', 'number', 0, 'Solver', { min: 0, softMax: 50, keyable: true, unit: 'cells²/s' }),
  p('vorticity', 'Vorticity', 'number', 2, 'Solver', { min: 0, softMax: 20, keyable: true, description: 'Vorticity confinement: curl detail.' }),
  p('damping', 'Damping', 'number', 0.2, 'Solver', { min: 0, softMax: 5, keyable: true, unit: '1/s' }),
  p('pressureIters', 'Pressure iterations', 'int', 40, 'Solver', { min: 1, max: 400 }),
  p('advection', 'Advection', 'enum', 'semiLagrangian', 'Solver', { options: opts(['semiLagrangian', 'Semi-Lagrangian'], ['macCormack', 'MacCormack']) }),
  p('boundary', 'Boundary', 'enum', 'closed', 'Solver', { options: FLUID_BOUNDARIES }),
  p('emitterStrength', 'Emitter strength', 'number', 2000, 'Solver', { min: 0, softMax: 4000, keyable: true, unit: 'u/s²' }),
  p('buoyancy', 'Buoyancy', 'number', 0, 'Solver', { softMin: -500, softMax: 500, keyable: true, unit: 'u/s²', description: 'Push on emitted smoke along the gravity direction (negative = sinks).' }),
  p('gravityAngle', 'Gravity direction', 'number', 90, 'Solver', { unit: '°', description: 'Direction smoke rises, in the plane (90 = up).' }),
  p('forceInput', 'Scene forces as input', 'number', 0, 'Solver', { min: 0, softMax: 10, keyable: true, description: 'Scale of scene forces reaching the domain, added as body forces (0 = off).' }),
  p('substeps', 'Sub-steps', 'int', 2, 'Solver', { min: 1, max: 16 }),
  p('timeScale', 'Speed', 'number', 1, 'Solver', { min: 0, softMax: 4 }),
  p('startFrame', 'Start frame', 'int', 0, 'Solver', {}),
  p('endFrame', 'End frame', 'int', -1, 'Solver', { description: '-1 = project end.' }),
  p('preRoll', 'Pre-roll', 'int', 0, 'Solver', { min: 0, max: 1000, description: 'Frames simulated before the start (not stored).' }),

  // cache
  p('cacheResolution', 'Cache resolution', 'int', 0, 'Cache', { min: 0, max: 1024, description: '0 = same as the solver.' }),
  p('frameStep', 'Frame step', 'int', 1, 'Cache', { min: 1, max: 8, description: 'Store every n-th frame and interpolate between.' }),
  p('particleResolution', 'Dot map resolution', 'int', 64, 'Cache', { min: 16, max: 128, description: 'Grid the particle stage samples on the GPU.' }),

  // stroke marking
  { owner: 'stroke', path: 'fluid.role', label: 'Fluid role', type: 'enum', default: 'none', keyable: false, group: 'Fluid',
    options: opts(['none', 'Carried'], ['emitter', 'Emitter'], ['wall', 'Wall']) },
  { owner: 'stroke', path: 'fluid.direction', label: 'Emit direction', type: 'enum', default: 'along', keyable: false, group: 'Fluid',
    options: opts(['along', 'Along the line'], ['sideways', 'Sideways'], ['outward', 'Outward']) },
  { owner: 'stroke', path: 'fluid.source', label: 'Strength from', type: 'enum', default: 'width', keyable: false, group: 'Fluid',
    options: opts(['width', 'Width'], ['pressure', 'Pressure'], ['constant', 'Constant']) },
  { owner: 'stroke', path: 'fluid.amount', label: 'Emit amount', type: 'number', default: 1, softMin: 0, softMax: 4, keyable: true, group: 'Fluid' },
]));
