import { registerNodeType } from './registry';

/**
 * Fluid effect nodes (spec "forces" > Fluid): a 2D Navier-Stokes domain on a drawing plane.
 *
 *   { type: 'fluid', surface: planeId, center: [x, y] (surface-local), size: [W, H] (units),
 *     ...settings (core/properties/fluid.props.ts, owner "node:fluid"),
 *     sim?: SimMeta (engine/fluid/cache.ts: cached run, stale-from frame) }
 *
 * Reach follows the force rule (engine/forces/prepare.ts forceScope): parented under the surface (default)
 * = strokes on that plane; at the root = global; `attach: { layer | stroke }`. The domain always lies on
 * `surface`, independent of reach. Strokes are marked with `stroke.fluid = { role: 'emitter' | 'wall', ... }`.
 */
registerNodeType({
  id: 'fluid',
  label: 'Fluid',
  order: 45,
  defaults: () => ({ enabled: true, surface: '', center: [0, 0], size: [1920, 1080] }),
});
