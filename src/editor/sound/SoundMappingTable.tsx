/**
 * Sound mapping table: one row per sound target (pitch, level, pan...) with the stroke input that
 * drives it (pen pressure, drawing speed, x, y...) and how much (-1..1, negative inverts; keyable).
 * Rows whose input is None are dimmed. Edits go through the registry properties
 * `map.<target>.input` / `map.<target>.amount` (owner "style:sound").
 */
import type { Id } from '../../core';
import { SOUND_INPUT_LABELS, SOUND_TARGET_LABELS, SOUND_TARGETS, type SoundTarget } from '../../core/sound/model';
import { KeyButton } from '../keys/KeyButton';
import { SOUND_INPUT_ORDER } from './soundStyleOps';
import { editSoundValue, SoundWidget, useSoundValue } from './SoundPropRow';

/** Short row names (the registry label is the tooltip). */
const TARGET_SHORT: Record<SoundTarget, string> = {
  pitch: 'Pitch', level: 'Level', swell: 'Swell', pan: 'Pan', tone: 'Tone', distance: 'Distance',
  spread: 'Pitch spread', density: 'Density', grain: 'Grain length', scan: 'Scan (sound)',
};

const INPUT_OPTIONS = SOUND_INPUT_ORDER.map((v) => ({ value: v, label: v === 'none' ? '—' : SOUND_INPUT_LABELS[v] }));

function MapRow({ target, prefix, t }: { target: Id; prefix: string; t: SoundTarget }) {
  const input = useSoundValue(target, prefix, `map.${t}.input`);
  const amount = useSoundValue(target, prefix, `map.${t}.amount`);
  const quiet = input.value === 'none' || input.value === undefined;
  return (
    <div className={`pds-map-row ${quiet ? 'pds-quiet' : ''}`}>
      <span className="pds-map-target" title={SOUND_TARGET_LABELS[t]}>
        {TARGET_SHORT[t]}
      </span>
      <div className="pd-value">
        {input.def ? (
          <SoundWidget
            def={input.def}
            value={input.value}
            target={target}
            full={input.full}
            options={INPUT_OPTIONS}
            title={`${SOUND_TARGET_LABELS[t]}: driven by`}
            onChange={(v, ph) => editSoundValue(target, input.full, input.def, v, ph)}
          />
        ) : null}
      </div>
      <div className="pd-value pds-map-amount">
        {amount.def ? (
          <SoundWidget
            def={amount.def}
            value={amount.value}
            target={target}
            full={amount.full}
            title="Amount (-1..1; negative inverts). Drag, or click to type"
            onChange={(v, ph) => editSoundValue(target, amount.full, amount.def, v, ph)}
          />
        ) : null}
      </div>
      {amount.def?.keyable ? <KeyButton target={target} path={amount.full} def={amount.def} base={amount.base} /> : <span className="pd-key-spacer" />}
    </div>
  );
}

export function SoundMappingTable({ target, prefix }: { target: Id; prefix: string }) {
  return (
    <div className="pds-map" role="table" aria-label="Sound mapping">
      <div className="pds-map-row pds-map-head" role="row">
        <span>Sound</span>
        <span>follows</span>
        <span>amount</span>
        <span />
      </div>
      {SOUND_TARGETS.map((t) => (
        <MapRow key={t} target={target} prefix={prefix} t={t} />
      ))}
    </div>
  );
}
