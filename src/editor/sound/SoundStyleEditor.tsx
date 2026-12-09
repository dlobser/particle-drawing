/**
 * Editor of one sound style in the Look panel (docs/DECISIONS.md "Stroke sound"): a preset menu, then
 * groups instead of one long list: Source (built-in synth or my sound), Sustain, Pitch, Mapping
 * (which stroke data drives which part of the sound), and the rarer Grains and Space, collapsed.
 * Rows are the registry properties of owner "style:sound" (keys, drivers, undo as everywhere else).
 * The master effects (echo, reverb) are SoundFxSection, once per Look panel.
 */
import { useState } from 'react';
import type { Id } from '../../core';
import { listSoundPresets } from '../../core/sound/presets';
import { editProperty } from '../state/edit';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { SoundAssetPicker } from './SoundAssetPicker';
import { SOUND_FX_SECTION } from './SoundFxSection';
import { SoundMappingTable } from './SoundMappingTable';
import { SoundPropRow, useSoundValue } from './SoundPropRow';
import { revealSoundSection, SoundSection } from './SoundSection';
import { importSoundAsset } from './soundAssets';
import { applySoundPresetCommand, soundAssetsOf } from './soundStyleOps';
import { toggleStrokeSound } from './soundSwitch';
import './sound.css';

/** Two or more mutually exclusive choices as a row of buttons (one enum property). */
function Segmented(p: { target: Id; full: string; value: string; label: string; title?: string; choices: { value: string; label: string; title?: string }[] }) {
  return (
    <div className="pd-row">
      <label className="pd-label" title={p.title}>
        {p.label}
      </label>
      <div className="pd-value pds-seg" role="radiogroup" aria-label={p.label}>
        {p.choices.map((c) => (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={p.value === c.value}
            className={`pds-seg-btn ${p.value === c.value ? 'pds-seg-on' : ''}`}
            title={c.title}
            onClick={() => p.value !== c.value && editProperty(p.target, p.full, c.value, 'commit', `Change ${p.label}`)}
          >
            {c.label}
          </button>
        ))}
      </div>
      <span className="pd-key-spacer" />
    </div>
  );
}

function PresetRow({ lookId, index, onNeedsSound }: { lookId: Id; index: number; onNeedsSound(): void }) {
  const presets = listSoundPresets();
  const style = docStore.doc.looks.find((l) => l.id === lookId)?.styles[index] as Record<string, unknown> | undefined;
  const last = presets.find((p) => p.id === style?.preset);
  return (
    <div className="pd-row">
      <label className="pd-label" title="Replace this style's settings with a preset (one undo step). The chosen sound file is kept.">
        Preset
      </label>
      <div className="pd-value">
        <select
          className="pd-select"
          value=""
          title={last ? `Last preset applied: ${last.name}` : 'Start from a preset'}
          onChange={(e) => {
            const id = e.target.value;
            if (!id) return;
            const r = applySoundPresetCommand(docStore.doc, lookId, index, id);
            if (!r) return;
            docStore.execute(r.command);
            if (!r.needsSound) return;
            onNeedsSound();
            // no sound in the project yet: ask for a file right away (still inside the user's gesture)
            if (!soundAssetsOf(docStore.doc).length) void importSoundAsset({ target: lookId, path: `styles.${index}.asset` });
          }}
        >
          <option value="">{last ? `Preset… (last: ${last.name})` : 'Preset…'}</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id} title={p.description}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <span className="pd-key-spacer" />
    </div>
  );
}

export function SoundStyleEditor({ lookId, index }: { lookId: Id; index: number }) {
  useEditor((s) => s.revision);
  const prefix = `styles.${index}.`;
  const source = String(useSoundValue(lookId, prefix, 'source').value);
  const wave = String(useSoundValue(lookId, prefix, 'wave').value);
  const asset = String(useSoundValue(lookId, prefix, 'asset').value ?? '');
  const sustainMode = String(useSoundValue(lookId, prefix, 'sustainMode').value);
  const [askSound, setAskSound] = useState(false);
  const sample = source === 'sample';
  const prompt = askSound && sample && !asset;
  const row = (path: string, label?: string) => <SoundPropRow target={lookId} prefix={prefix} path={path} label={label} />;

  return (
    <div className="pds-editor">
      <PresetRow lookId={lookId} index={index} onNeedsSound={() => setAskSound(true)} />

      <SoundSection id="source" title="Source" summary={sample ? 'my sound' : wave} forceOpen={prompt}>
        <Segmented
          target={lookId}
          full={`${prefix}source`}
          value={source}
          label="Source"
          title="Where the sound comes from"
          choices={[
            { value: 'synth', label: 'Built-in synth', title: 'Tones made by the app (sine, saw, noise, plucked string)' },
            { value: 'sample', label: 'My sound', title: 'A sound file of yours, played in small grains along each line' },
          ]}
        />
        {sample ? (
          <>
            <SoundAssetPicker target={lookId} prefix={prefix} value={asset} prompt={prompt} onPicked={() => setAskSound(false)} />
            {row('sampleStart')}
            {row('sampleRange')}
          </>
        ) : (
          row('wave')
        )}
        {row('level')}
      </SoundSection>

      <SoundSection id="sustain" title="Sustain" summary={sustainMode === 'infinite' ? 'while on screen' : 'for a time'}>
        {row('attack')}
        <Segmented
          target={lookId}
          full={`${prefix}sustainMode`}
          value={sustainMode}
          label="Sustain"
          title="How long a line keeps sounding after it appears"
          choices={[
            { value: 'seconds', label: 'Seconds', title: 'Sound for a set time, then fade out' },
            { value: 'infinite', label: 'Infinite ∞', title: 'Sound as long as the line is on screen' },
          ]}
        />
        {sustainMode === 'infinite' ? null : row('sustain')}
        {row('release')}
      </SoundSection>

      <SoundSection id="pitch" title="Pitch">
        {row('note')}
        {row('pitchRange')}
        {row('quantize')}
        {row('spread')}
      </SoundSection>

      <SoundSection id="mapping" title="Mapping" summary="what the line's data changes">
        <p className="pds-note">Which stroke data changes each part of the sound. Amount below 0 inverts.</p>
        <SoundMappingTable target={lookId} prefix={prefix} />
      </SoundSection>

      <SoundSection id="grains" title="Grains" defaultOpen={false} summary="density, length, scan">
        {row('density')}
        {row('grainLength')}
        {row('grainShape')}
        {row('points')}
        {row('scanRate')}
        {row('scanJitter')}
      </SoundSection>

      <SoundSection id="space" title="Space" defaultOpen={false} summary="pan, tone, echo, reverb">
        {row('panWidth', 'Pan width')}
        {row('tone')}
        {row('echoSend')}
        {row('reverbSend')}
        <div className="pds-link-row">
          <button type="button" className="pd-btn pd-small" title="Echo time, reverb size and the master level, shared by all sound styles" onClick={() => revealSoundSection(SOUND_FX_SECTION)}>
            Echo and reverb settings…
          </button>
        </div>
      </SoundSection>
    </div>
  );
}

/** A sound style while stroke sound is off: one collapsed, disabled row with a way to turn it on. */
export function SoundOffRow() {
  return (
    <div className="pd-style pds-off" aria-disabled="true">
      <span className="pds-off-name">Sound</span>
      <span className="pds-off-note">Stroke sound is off</span>
      <button type="button" className="pd-btn pd-small" title="Turn stroke sound on for this project (Animate > Stroke sound)" onClick={() => toggleStrokeSound(true)}>
        Turn on
      </button>
    </div>
  );
}
