/**
 * Sound style (core/sound/model.ts). Owner "style:sound". Defaults come from DEFAULT_SOUND_STYLE so
 * the registry and the generator agree. Level, pitch, tone, envelope, grain and send amounts are
 * keyable (Look track paths `styles.<i>.<path>`); the mapping is `map.<target>.input` (enum) and
 * `map.<target>.amount` (-1..1).
 */
import {
  DEFAULT_SOUND_STYLE as D, SOUND_INPUTS, SOUND_INPUT_LABELS, SOUND_TARGETS, SOUND_TARGET_LABELS,
} from '../sound/model';
import { registerProperties, type PropertyDef } from './registry';

const O = 'style:sound';
const opts = <T extends string>(list: readonly T[], label: (v: T) => string) => list.map((value) => ({ value, label: label(value) }));

const mapDefs: PropertyDef[] = SOUND_TARGETS.flatMap((t): PropertyDef[] => [
  { owner: O, path: `map.${t}.input`, label: `${SOUND_TARGET_LABELS[t]} from`, type: 'enum', default: D.map[t].input, keyable: false, group: 'Sound mapping',
    options: opts(SOUND_INPUTS, (v) => SOUND_INPUT_LABELS[v]) },
  { owner: O, path: `map.${t}.amount`, label: `${SOUND_TARGET_LABELS[t]} amount`, type: 'number', default: D.map[t].amount, min: -1, max: 1, keyable: true, group: 'Sound mapping' },
]);

registerProperties([
  { owner: O, path: 'enabled', label: 'Enabled', type: 'boolean', default: D.enabled, keyable: false, group: 'Sound' },
  { owner: O, path: 'source', label: 'Source', type: 'enum', default: D.source, keyable: false, group: 'Sound',
    options: [{ value: 'synth', label: 'Built-in synth' }, { value: 'sample', label: 'Sound asset (granulated)' }] },
  { owner: O, path: 'wave', label: 'Synth', type: 'enum', default: D.wave, keyable: false, group: 'Sound',
    options: [{ value: 'sine', label: 'Sine' }, { value: 'saw', label: 'Saw' }, { value: 'noise', label: 'Noise' }, { value: 'pluck', label: 'Plucked string' }] },
  { owner: O, path: 'asset', label: 'Sound', type: 'assetRef', default: D.asset, keyable: false, group: 'Sound',
    description: 'An imported sound (source "Sound asset"). Position along the line scans the read position in the sound.' },
  { owner: O, path: 'level', label: 'Level', type: 'number', default: D.level, min: 0, softMax: 2, keyable: true, group: 'Sound' },
  { owner: O, path: 'note', label: 'Base note', type: 'number', default: D.note, min: 0, max: 127, step: 1, unit: 'MIDI', keyable: true, group: 'Sound',
    description: '57 = A3 (220 Hz). For sounds: the note at which they play unchanged.' },
  { owner: O, path: 'pitchRange', label: 'Pitch range', type: 'number', default: D.pitchRange, min: 0, max: 96, unit: 'st', keyable: true, group: 'Sound' },
  { owner: O, path: 'quantize', label: 'Scale', type: 'enum', default: D.quantize, keyable: false, group: 'Sound',
    options: [{ value: 'none', label: 'Free (no scale)' }, { value: 'chromatic', label: 'Chromatic' }, { value: 'major', label: 'Major' }, { value: 'minor', label: 'Minor' }, { value: 'pentatonic', label: 'Pentatonic' }] },
  { owner: O, path: 'tone', label: 'Tone', type: 'number', default: D.tone, min: 0, max: 1, keyable: true, group: 'Sound' },
  { owner: O, path: 'panWidth', label: 'Stereo width', type: 'number', default: D.panWidth, min: 0, max: 1, keyable: true, group: 'Sound' },
  { owner: O, path: 'attack', label: 'Attack', type: 'number', default: D.attack, min: 0, softMax: 2, unit: 's', keyable: true, group: 'Sound envelope' },
  { owner: O, path: 'sustainMode', label: 'Sustain', type: 'enum', default: D.sustainMode, keyable: false, group: 'Sound envelope',
    options: [{ value: 'seconds', label: 'For a time' }, { value: 'infinite', label: 'While on screen' }] },
  { owner: O, path: 'sustain', label: 'Sustain time', type: 'number', default: D.sustain, min: 0, softMax: 10, unit: 's', keyable: true, group: 'Sound envelope' },
  { owner: O, path: 'release', label: 'Release', type: 'number', default: D.release, min: 0, max: 4, unit: 's', keyable: true, group: 'Sound envelope' },
  { owner: O, path: 'density', label: 'Grains per second', type: 'number', default: D.density, min: 0, softMax: 120, keyable: true, group: 'Grains' },
  { owner: O, path: 'grainLength', label: 'Grain length', type: 'number', default: D.grainLength, min: 0.005, softMax: 1, unit: 's', keyable: true, group: 'Grains' },
  { owner: O, path: 'grainShape', label: 'Grain softness', type: 'number', default: D.grainShape, min: 0.01, max: 0.5, keyable: true, group: 'Grains' },
  { owner: O, path: 'points', label: 'Points per line', type: 'int', default: D.points, min: 8, max: 32, keyable: false, group: 'Grains' },
  { owner: O, path: 'scanRate', label: 'Scan speed', type: 'number', default: D.scanRate, min: 0, softMax: 4, unit: '/s', keyable: true, group: 'Grains',
    description: 'How many times per second the read head runs along the line (0 = grains pick random points).' },
  { owner: O, path: 'scanJitter', label: 'Scan jitter', type: 'number', default: D.scanJitter, min: 0, max: 1, keyable: true, group: 'Grains' },
  { owner: O, path: 'spread', label: 'Pitch spread', type: 'number', default: D.spread, min: 0, softMax: 12, unit: 'st', keyable: true, group: 'Grains' },
  { owner: O, path: 'sampleStart', label: 'Sound start', type: 'number', default: D.sampleStart, min: 0, max: 1, keyable: true, group: 'Grains' },
  { owner: O, path: 'sampleRange', label: 'Sound range', type: 'number', default: D.sampleRange, min: 0, max: 1, keyable: true, group: 'Grains' },
  { owner: O, path: 'echoSend', label: 'Echo send', type: 'number', default: D.echoSend, min: 0, max: 1, keyable: true, group: 'Sound effects' },
  { owner: O, path: 'reverbSend', label: 'Reverb send', type: 'number', default: D.reverbSend, min: 0, max: 1, keyable: true, group: 'Sound effects' },
  ...mapDefs,
]);
