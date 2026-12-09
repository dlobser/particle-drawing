/**
 * Pure rules for the sound style UI (Look panel, docs/DECISIONS.md "Stroke sound"): what the Look
 * panel shows with stroke sound on or off, which document assets are sounds, the mapping input order,
 * and applying a preset to a sound style as one undo step (the chosen sound is kept). No DOM, no store.
 */
import { mutate, type Asset, type Command, type Id, type LookStyle, type PDDocument, type Settings } from '../../core';
import { isSoundStyle, isStrokeSoundOn, SOUND_INPUTS, SOUND_STYLE, type SoundInput } from '../../core/sound/model';
import { soundPreset, soundStyleFromPreset } from '../../core/sound/presets';

/** Label of the sound style in the Look panel and its "Add style…" menu. */
export const SOUND_STYLE_LABEL = 'Sound';

/** "Add style…" choices: the render styles, plus Sound only while stroke sound is on. */
export function addStyleChoices(renderStyles: readonly { id: string; label: string }[], settings: Settings | Record<string, unknown> | undefined): { id: string; label: string }[] {
  const out = renderStyles.filter((s) => s.id !== SOUND_STYLE).map((s) => ({ id: s.id, label: s.label }));
  if (isStrokeSoundOn(settings)) out.push({ id: SOUND_STYLE, label: SOUND_STYLE_LABEL });
  return out;
}

/**
 * How a style row is shown: 'style' = the usual editor, 'sound' = the sound style editor,
 * 'sound-off' = one collapsed, disabled row (stroke sound is off; the data stays in the Look).
 */
export type StyleRowMode = 'style' | 'sound' | 'sound-off';

export function styleRowMode(style: { type?: unknown }, settings: Settings | Record<string, unknown> | undefined): StyleRowMode {
  if (!isSoundStyle(style)) return 'style';
  return isStrokeSoundOn(settings) ? 'sound' : 'sound-off';
}

/** Mapping inputs in menu order: None, then what people reach for first (pressure, speed), then the rest. */
export const SOUND_INPUT_ORDER: readonly SoundInput[] = (() => {
  const first: SoundInput[] = ['none', 'pressure', 'speed'];
  return [...first, ...SOUND_INPUTS.filter((i) => !first.includes(i))];
})();

const AUDIO_EXT = /\.(wav|mp3|ogg|oga|flac|m4a|aac|webm)$/i;

/** Is this document asset a sound (by mime, data URL or file name)? */
export function isSoundAsset(a: Asset): boolean {
  return Boolean(a.mime?.startsWith('audio/') || a.dataUrl?.startsWith('data:audio/') || AUDIO_EXT.test(a.file ?? '') || AUDIO_EXT.test(a.name ?? ''));
}

export function soundAssetsOf(doc: PDDocument): Asset[] {
  return doc.assets.filter(isSoundAsset);
}

/**
 * The style a preset makes from an existing sound style: the preset's parameters over the defaults,
 * keeping the existing `asset` (when it has one) and `enabled`. `needsSound`: the preset plays a sound
 * (source 'sample') and there is none to keep, so the UI should ask for one.
 */
export function presetStyleFor(old: LookStyle | Record<string, unknown>, presetId: string): { style: LookStyle; needsSound: boolean } {
  const o = old as Record<string, unknown>;
  const keep: Record<string, unknown> = {};
  if (typeof o.asset === 'string' && o.asset) keep.asset = o.asset;
  if (o.enabled === false) keep.enabled = false;
  const style = soundStyleFromPreset(presetId, keep) as unknown as LookStyle;
  const needsSound = (soundPreset(presetId)?.style.source ?? 'synth') === 'sample' && !keep.asset;
  return { style, needsSound };
}

/** Replace the sound style at `index` of a Look with a preset (one undo step). Null when it is not a sound style. */
export function applySoundPresetCommand(doc: PDDocument, lookId: Id, index: number, presetId: string): { command: Command; needsSound: boolean } | null {
  const old = doc.looks.find((l) => l.id === lookId)?.styles[index];
  if (!old || !isSoundStyle(old)) return null;
  const { style, needsSound } = presetStyleFor(old, presetId);
  const name = soundPreset(presetId)?.name ?? presetId;
  const set = (d: PDDocument, s: LookStyle) => {
    const look = d.looks.find((l) => l.id === lookId);
    if (look) look.styles[index] = s;
  };
  return { command: mutate(`Sound preset "${name}"`, { ids: [lookId] }, (d) => set(d, structuredClone(style)), (d) => set(d, old)), needsSound };
}
