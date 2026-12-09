/**
 * Stroke sound master effects (core/sound/model.ts). Owner "soundFx": these live on the settings
 * object (paths are relative to settings, e.g. `soundFx.echo.time`), but under their own owner so the
 * Inspector's project settings list (owner "settings") does not show them while stroke sound is off.
 * Show them with `<PropertyList target={SETTINGS_ID} owner="soundFx" />` when `settings.strokeSound`
 * is on. Not keyable (the stroke sound bus is one fixed chain per render). The switch itself,
 * `strokeSound`, is in settings.props.ts.
 */
import { DEFAULT_SOUND_FX } from '../sound/model';
import { registerProperties } from './registry';

const fx = DEFAULT_SOUND_FX;

registerProperties([
  { owner: 'soundFx', path: 'soundFx.master', label: 'Master level', type: 'number', default: fx.master, min: 0, softMax: 2, keyable: false, group: 'Stroke sound' },
  { owner: 'soundFx', path: 'soundFx.maxGrains', label: 'Grains per frame (most)', type: 'int', default: fx.maxGrains, min: 1, softMax: 4000, keyable: false, group: 'Stroke sound',
    description: 'Budget: at most this many grains start per frame; the quietest are dropped first.' },
  { owner: 'soundFx', path: 'soundFx.echo.time', label: 'Echo time', type: 'number', default: fx.echo.time, min: 0.01, max: 2, unit: 's', keyable: false, group: 'Echo' },
  { owner: 'soundFx', path: 'soundFx.echo.feedback', label: 'Echo feedback', type: 'number', default: fx.echo.feedback, min: 0, max: 0.95, keyable: false, group: 'Echo' },
  { owner: 'soundFx', path: 'soundFx.echo.tone', label: 'Echo tone', type: 'number', default: fx.echo.tone, min: 0, max: 1, keyable: false, group: 'Echo' },
  { owner: 'soundFx', path: 'soundFx.echo.pingPong', label: 'Ping-pong', type: 'boolean', default: fx.echo.pingPong, keyable: false, group: 'Echo' },
  { owner: 'soundFx', path: 'soundFx.echo.level', label: 'Echo level', type: 'number', default: fx.echo.level, min: 0, softMax: 1.5, keyable: false, group: 'Echo' },
  { owner: 'soundFx', path: 'soundFx.reverb.size', label: 'Reverb size', type: 'number', default: fx.reverb.size, min: 0, max: 1, keyable: false, group: 'Reverb' },
  { owner: 'soundFx', path: 'soundFx.reverb.damping', label: 'Reverb damping', type: 'number', default: fx.reverb.damping, min: 0, max: 1, keyable: false, group: 'Reverb' },
  { owner: 'soundFx', path: 'soundFx.reverb.width', label: 'Reverb width', type: 'number', default: fx.reverb.width, min: 0, max: 1, keyable: false, group: 'Reverb' },
  { owner: 'soundFx', path: 'soundFx.reverb.level', label: 'Reverb level', type: 'number', default: fx.reverb.level, min: 0, softMax: 1.5, keyable: false, group: 'Reverb' },
]);
