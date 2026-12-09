import { describe, expect, it } from 'vitest';
import { createDocument, DocStore, type LookStyle } from '../../core';
import { createSoundStyle, DEFAULT_SOUND_STYLE } from '../../core/sound/model';
import { soundStyleFromPreset } from '../../core/sound/presets';
import { addStyleChoices, applySoundPresetCommand, isSoundAsset, presetStyleFor, SOUND_INPUT_ORDER, styleRowMode } from './soundStyleOps';

const RENDER = [{ id: 'particles', label: 'Dots' }, { id: 'line', label: 'Line' }];

describe('sound style UI rules', () => {
  it('Sound is offered and edited only while stroke sound is on', () => {
    expect(addStyleChoices(RENDER, { strokeSound: false }).map((c) => c.id)).toEqual(['particles', 'line']);
    expect(addStyleChoices(RENDER, {}).some((c) => c.id === 'sound')).toBe(false);
    expect(addStyleChoices(RENDER, { strokeSound: true }).map((c) => c.id)).toEqual(['particles', 'line', 'sound']);
    expect(styleRowMode({ type: 'particles' }, { strokeSound: false })).toBe('style');
    expect(styleRowMode({ type: 'sound' }, { strokeSound: false })).toBe('sound-off');
    expect(styleRowMode({ type: 'sound' }, undefined)).toBe('sound-off');
    expect(styleRowMode({ type: 'sound' }, { strokeSound: true })).toBe('sound');
  });

  it('lists pressure and speed first, and every input once', () => {
    expect(SOUND_INPUT_ORDER.slice(0, 3)).toEqual(['none', 'pressure', 'speed']);
    expect(new Set(SOUND_INPUT_ORDER).size).toBe(SOUND_INPUT_ORDER.length);
  });

  it('recognises sound assets', () => {
    expect(isSoundAsset({ id: 'a', mime: 'audio/wav' })).toBe(true);
    expect(isSoundAsset({ id: 'b', name: 'take.mp3' })).toBe(true);
    expect(isSoundAsset({ id: 'c', mime: 'image/png', dataUrl: 'data:image/png;base64,' })).toBe(false);
  });

  it('a preset replaces the parameters but keeps the chosen sound and the off switch', () => {
    const old = { ...createSoundStyle({ source: 'sample', asset: 'snd1', level: 3, enabled: false }) };
    const { style, needsSound } = presetStyleFor(old, 'reed-pluck');
    expect(style).toMatchObject({ type: 'sound', wave: 'pluck', source: 'synth', asset: 'snd1', enabled: false, preset: 'reed-pluck' });
    expect(style.level).toBe(soundStyleFromPreset('reed-pluck').level);
    expect(needsSound).toBe(false);
    // Tape Scrub plays a sound: kept when there is one, asked for when there is none
    expect(presetStyleFor(old, 'tape-scrub')).toMatchObject({ needsSound: false, style: { source: 'sample', asset: 'snd1' } });
    expect(presetStyleFor(createSoundStyle(), 'tape-scrub')).toMatchObject({ needsSound: true, style: { source: 'sample', asset: '' } });
  });

  it('applying a preset in a Look is one undo step', () => {
    const doc = createDocument();
    const look = doc.looks[0];
    const before = createSoundStyle({ asset: 'snd9', note: 40 }) as unknown as LookStyle;
    look.styles.push(before);
    const i = look.styles.length - 1;
    const store = new DocStore(doc);
    expect(applySoundPresetCommand(store.doc, look.id, 0, 'dust')).toBeNull(); // not a sound style
    const r = applySoundPresetCommand(store.doc, look.id, i, 'dust')!;
    store.execute(r.command);
    const now = () => store.doc.looks.find((l) => l.id === look.id)!.styles[i] as Record<string, unknown>;
    expect(now()).toMatchObject({ wave: 'noise', asset: 'snd9', preset: 'dust' });
    expect(now().note).not.toBe(40);
    store.undo();
    expect(now()).toBe(before);
    expect(now().note).toBe(40);
    store.redo();
    expect(now().wave).toBe('noise');
    expect(DEFAULT_SOUND_STYLE.asset).toBe('');
  });
});
