import { registerProperties } from './registry';

registerProperties([
  { owner: 'settings', path: 'fps', label: 'Frame rate', type: 'number', default: 24, min: 1, max: 240, keyable: false, group: 'Project' },
  { owner: 'settings', path: 'frames', label: 'Frames', type: 'int', default: 240, min: 1, keyable: false, group: 'Project' },
  { owner: 'settings', path: 'width', label: 'Width', type: 'int', default: 1920, min: 16, max: 16384, unit: 'px', keyable: false, group: 'Project' },
  { owner: 'settings', path: 'height', label: 'Height', type: 'int', default: 1080, min: 16, max: 16384, unit: 'px', keyable: false, group: 'Project' },
  { owner: 'settings', path: 'background', label: 'Background', type: 'color', default: [1, 1, 1, 1], keyable: true, group: 'Project' },
  { owner: 'settings', path: 'seed', label: 'Project seed', type: 'int', default: 1, min: 0, keyable: true, group: 'Project' },
  { owner: 'settings', path: 'simpleMode', label: 'Simple mode', type: 'boolean', default: false, keyable: false, group: 'Project',
    description: 'Turn off every dynamic feature (forces, fluid, smear, echoes, trails, drivers, tweens, depth effects, accumulation passes, draw-on, moving grain): plain frame-by-frame animation. Nothing is deleted; switching it off restores everything. Renders follow it.' },
  // core/sound/model.ts STROKE_SOUND_PATH; the master effects are owner 'soundFx' (strokeSound.props.ts)
  { owner: 'settings', path: 'strokeSound', label: 'Stroke sound', type: 'boolean', default: false, keyable: false, group: 'Project',
    description: 'Lines whose Look has a Sound style make sound (granular synthesis driven by the line: position, pressure, speed, width, brightness...). Off: nothing is computed and exports have no stroke sound.' },
]);
