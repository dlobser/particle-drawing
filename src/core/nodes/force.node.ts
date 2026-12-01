import { registerNodeType } from './registry';

/** Force nodes (spec section "forces"). Data only for now: no force is evaluated yet. */
registerNodeType({
  id: 'force',
  label: 'Force',
  order: 40,
  defaults: () => ({ kind: 'wave', target: 'both', timing: 'afterDrawn', strength: 12, radius: 600 }),
});
