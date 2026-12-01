import { registerNodeType } from './registry';

/**
 * Symmetry frame (spec "symmetry"): a small node defining a centre and X/Y/Z directions for
 * symmetry effects. Shows as axis lines and a centre mark in the viewport; never renders.
 * Move/rotate/scale it with the manipulator; parent it to a surface, group or camera; key it.
 */
registerNodeType({
  id: 'symmetryFrame',
  label: 'Symmetry frame',
  order: 60,
  defaults: () => ({}),
});
