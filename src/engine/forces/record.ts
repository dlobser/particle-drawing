/**
 * Packed force record: 24 x vec4 (96 floats) per force. The same numbers drive the CPU maths
 * (math.ts, used by the bake stage and unit tests) and the WGSL particle stage (forces.wgsl.ts),
 * so the two stay identical.
 *
 *   0-15   worldToLocal (full inverse of the force's world matrix, column-major; falloff shape)
 *   16-18  R column 0 (unit X axis of the force in world), 20-22 column 1, 24-26 column 2
 *   28-30  centre (world)
 *   32 kind id, 33 strength (x follow multiplier), 34 radius, 35 core
 *   36 falloff preset, 37 shape, 38 max offset (0 = none), 39 particle multiplier
 *   40 timing, 41 delay (s), 42 rise (s), 43 stroke multiplier
 *   44-59  kind parameters P[0..15] (see KIND_PARAMS)
 *   60-75  custom falloff table (16 samples over 0..1)
 *   76     space (0 world, 1 surface), 77 enabled, 78 field block slot (GPU table only, fieldGpu.ts), 79-95 spare
 */
export const FORCE_VEC4S = 24;
export const FORCE_FLOATS = FORCE_VEC4S * 4;
export const MAX_FORCES = 32;

export const R_INV = 0, R_AX = 16, R_AY = 20, R_AZ = 24, R_C = 28;
export const R_KIND = 32, R_STRENGTH = 33, R_RADIUS = 34, R_CORE = 35;
export const R_FALLOFF = 36, R_SHAPE = 37, R_MAXOFF = 38, R_PMUL = 39;
export const R_TIMING = 40, R_DELAY = 41, R_RISE = 42, R_SMUL = 43;
export const R_P = 44, R_TABLE = 60, R_SPACE = 76, R_ENABLED = 77, R_FIELD = 78;

export const FORCE_KINDS = [
  'gravity', 'field', 'swirl', 'noise', 'wave', 'cymatics',
  'tornado', 'torus', 'shell', 'lineAttract', 'twistString', 'burst', 'cone', 'recall', 'freeze',
  'wind', 'drift', 'followPath', 'attractShape', 'bend', 'twist', 'taper', 'lattice', 'collide', 'audio',
] as const;
export type ForceKind = (typeof FORCE_KINDS)[number];
export const KIND_ID: Record<ForceKind, number> = Object.fromEntries(FORCE_KINDS.map((k, i) => [k, i])) as Record<ForceKind, number>;

export const KIND_LABEL: Record<ForceKind, string> = {
  gravity: 'Gravity point', field: 'Vector field', swirl: 'Swirl', noise: 'Noise', wave: 'Wave', cymatics: 'Cymatics plate',
  tornado: 'Tornado', torus: 'Torus', shell: 'Shell', lineAttract: 'Line attract', twistString: 'Twist string',
  burst: 'Burst', cone: 'Cone push', recall: 'Recall', freeze: 'Freeze', wind: 'Wind', drift: 'Drift',
  followPath: 'Follow path', attractShape: 'Attract to shape', bend: 'Bend', twist: 'Twist', taper: 'Taper',
  lattice: 'Lattice (later)', collide: 'Collide (later)', audio: 'Audio (later)',
};

/**
 * Kinds that need CPU-only data (other strokes' polylines): evaluated in the bake stage only; their
 * particle-stage contribution is skipped (documented in ARCHITECTURE.md). Vector fields are not in
 * this list: their grids are packed for the dots (fieldGpu.ts).
 */
export const CPU_ONLY_KINDS = new Set<ForceKind>(['followPath', 'attractShape', 'lattice', 'collide', 'audio']);
/** Flow-type forces: "age as travel" integrates along the flow. */
export const FLOW_KINDS = new Set<ForceKind>(['field', 'swirl', 'noise', 'drift', 'wind', 'followPath', 'tornado']);

/** Kind parameter names in P[] order (property paths on the force node). */
export const KIND_PARAMS: Partial<Record<ForceKind, string[]>> = {
  gravity: ['power', 'overshoot'],
  field: ['steps', 'fieldBlend', 'scrollX', 'scrollY', 'fieldRotate'],
  swirl: ['twist', 'inward', 'angularSpeed'],
  noise: ['frequency', 'speed', 'octaves', 'roughness', 'noiseType', 'seed', 'steps'],
  wave: ['wavelength', 'speed', 'phase', 'waveDir', 'waveShape', 'pulse'],
  cymatics: ['modeN', 'modeM', 'plateSize'],
  tornado: ['twist', 'inward', 'angularSpeed', 'height'],
  torus: ['ringRadius', 'shimmer', 'speed', 'lobes'],
  shell: ['shellRadius', 'shimmer', 'speed'],
  lineAttract: ['segLength'],
  twistString: ['ringRadius', 'twist', 'angularSpeed'],
  burst: ['triggerFrame', 'rate', 'decay'],
  cone: ['coneAngle', 'softness'],
  freeze: ['freezeFrame'],
  wind: ['gust', 'gustFreq', 'seed'],
  drift: ['frequency', 'speed', 'focusRadius', 'seed'],
  followPath: [],
  attractShape: [],
};

export const SHAPES = ['sphere', 'infinite', 'slab', 'cylinder', 'box'] as const;
export const FALLOFFS = ['none', 'linear', 'smooth', 'invSquare', 'shell', 'custom'] as const;
export const TIMINGS = ['origin', 'afterDrawn', 'travel'] as const;
export const WAVE_DIRS = ['radial', 'normal', 'axis', 'tangent'] as const;
export const WAVE_SHAPES = ['point', 'line', 'plane'] as const;
export const NOISE_TYPES = ['curl', 'simplex'] as const;

/** Enum-valued kind params are packed as their index. */
export const ENUM_PARAMS: Record<string, readonly string[]> = {
  waveDir: WAVE_DIRS,
  waveShape: WAVE_SHAPES,
  noiseType: NOISE_TYPES,
};
