/**
 * Animate > Stroke sound (lines make sound): the switch of the stroke sound feature
 * (settings.strokeSound, editor/sound/soundSwitch.ts). Off by default; while off the editor shows no
 * sound UI except this item, the Inspector's project setting and "Turn on" on existing sound styles.
 */
import { strokeSoundOn, toggleStrokeSound } from '../sound/soundSwitch';
import { registerActions } from './registry';

registerActions([
  { id: 'audio.strokeSound', label: 'Stroke sound (lines make sound)', menu: 'Animate', group: 'z-audio', order: 0.5, checked: () => strokeSoundOn(), run: () => toggleStrokeSound() },
]);
