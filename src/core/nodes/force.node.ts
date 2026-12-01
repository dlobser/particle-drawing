import { registerNodeType } from './registry';

/**
 * Force nodes (spec "forces"). Evaluated by src/engine/forces (CPU bake stage + WGSL particle stage).
 * Every parameter is registered in core/properties/force.props.ts (owner "node:force"); fields left out
 * read their registered default. Scope follows attachment: a force parented under a group or surface
 * (or with `attach: { layer | stroke }`) reaches only that owner's strokes; at the root it is global.
 */
registerNodeType({
  id: 'force',
  label: 'Force',
  order: 40,
  defaults: () => ({ kind: 'wave', enabled: true, target: 'both', timing: 'afterDrawn', strength: 12, radius: 600 }),
});
