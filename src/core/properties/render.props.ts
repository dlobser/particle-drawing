/**
 * Render quality settings (spec "particles": accumulation passes, level of detail, baking).
 * Project fields under settings.accumulation / settings.render, Look fields under accumulation,
 * layer fields accumulate / autoBake.
 */
import { markDynamic, registerProperties } from './registry';

registerProperties(markDynamic('accumulation', [
  { owner: 'settings', path: 'accumulation.passes', label: 'Passes', type: 'int', default: 1, min: 1, max: 4096, keyable: false, group: 'Accumulation', description: 'Draw every frame N times with a different seed and combine. 1 = off.' },
  {
    owner: 'settings', path: 'accumulation.combine', label: 'Combine', type: 'enum', default: 'density', keyable: false, group: 'Accumulation',
    options: [{ value: 'density', label: 'Density (sum at 1/N)' }, { value: 'average', label: 'Average' }],
  },
  { owner: 'settings', path: 'accumulation.compensate', label: 'Opacity compensation', type: 'boolean', default: true, keyable: false, group: 'Accumulation' },
  { owner: 'settings', path: 'accumulation.dotScale', label: 'Dot size scale', type: 'number', default: 1, min: 0.05, max: 4, step: 0.01, keyable: true, group: 'Accumulation' },
  { owner: 'settings', path: 'accumulation.jitter', label: 'Sub-pixel jitter', type: 'boolean', default: true, keyable: false, group: 'Accumulation' },
  { owner: 'settings', path: 'accumulation.spreadShutter', label: 'Spread across shutter', type: 'boolean', default: false, keyable: false, group: 'Accumulation', description: 'Each pass at a different sub-frame time: motion blur.' },
  { owner: 'settings', path: 'accumulation.shutter', label: 'Shutter', type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, unit: 'frames', keyable: true, group: 'Accumulation' },
  { owner: 'settings', path: 'accumulation.viewport', label: 'Progressive viewport', type: 'boolean', default: false, keyable: false, group: 'Accumulation', description: 'While idle, keep adding passes in the viewport until it shows what a render gives (the Passes above, up to the viewport pass limit). Needs Passes > 1.' },
  { owner: 'settings', path: 'accumulation.viewportLimit', label: 'Viewport pass limit', type: 'int', default: 64, min: 1, max: 4096, keyable: false, group: 'Accumulation' },
  { owner: 'settings', path: 'accumulation.seed', label: 'Accumulation seed', type: 'int', default: 0, min: 0, keyable: true, group: 'Accumulation' },

  {
    owner: 'settings', path: 'render.fastWhen', label: 'Draw fewer dots', type: 'enum', default: 'interacting', keyable: false, group: 'Viewport',
    options: [
      { value: 'off', label: 'Never' },
      { value: 'moving', label: 'While moving the view or objects' },
      { value: 'interacting', label: 'While interacting' },
      { value: 'always', label: 'Always (draft)' },
    ],
    description: 'When the viewport draws a fraction of the dots to stay fast. While interacting = moving the view or objects, drawing, playing, scrubbing and dragging sliders. Renders are never affected.',
  },
  { owner: 'settings', path: 'render.fastFps', label: 'Target frame rate', type: 'number', default: 24, min: 0, max: 120, step: 1, unit: 'fps', keyable: false, group: 'Viewport', description: 'While drawing fewer dots, the dot count drops only as far as needed to hold this rate (down to about 2 %). 0 = always drop to Interactive detail.' },
  { owner: 'settings', path: 'render.lod', label: 'Interactive detail', type: 'number', default: 0.3, min: 0.02, max: 1, step: 0.01, keyable: false, group: 'Viewport', description: 'Fraction of dots drawn in Always (draft) mode, and while interacting when Target frame rate is 0.' },
  { owner: 'settings', path: 'render.quality', label: 'Final quality', type: 'number', default: 1, min: 0.1, max: 8, step: 0.1, keyable: false, group: 'Output', description: 'Density multiplier for final renders.' },
  { owner: 'settings', path: 'render.useBakes', label: 'Final renders use bakes', type: 'boolean', default: false, keyable: false, group: 'Output' },
  { owner: 'settings', path: 'render.autoBakeIdle', label: 'Auto bake after', type: 'number', default: 2, min: 0.2, max: 60, unit: 's', keyable: false, group: 'Bake' },
  { owner: 'settings', path: 'render.autoBakeBudget', label: 'Auto bake over', type: 'int', default: 2000000, min: 1000, keyable: false, group: 'Bake', unit: 'dots' },

  { owner: 'look', path: 'accumulation.enabled', label: 'Accumulate', type: 'boolean', default: true, keyable: false, group: 'Accumulation' },
  { owner: 'look', path: 'accumulation.seed', label: 'Accumulation seed', type: 'int', default: 0, min: 0, keyable: true, group: 'Accumulation' },

  { owner: 'layer', path: 'accumulate', label: 'Accumulate', type: 'boolean', default: true, keyable: false, group: 'Render' },
  { owner: 'layer', path: 'autoBake', label: 'Auto bake', type: 'boolean', default: false, keyable: false, group: 'Render' },
], (d) => d.group === 'Accumulation' || (d.owner === 'layer' && d.path === 'accumulate')));
