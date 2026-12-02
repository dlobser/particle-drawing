/** Expression presets: the spec's examples plus the user's saved formulas (localStorage). */
export interface ExpressionPreset {
  name: string;
  expr: string;
}

export const EXPRESSION_PRESETS: ExpressionPreset[] = [
  { name: 'Wobble around the keyed value', expr: 'value + sin(time * 2) * 10' },
  { name: 'Follow the bass of the first track', expr: 'value * (1 + audio("Audio 1", "low"))' },
  { name: 'Pulse on beats', expr: 'value * (1 + audio("Audio 1", "beat") * 0.5)' },
  { name: 'Vary across the group', expr: 'lerp(2, 30, ease(index / max(1, count - 1)))' },
  { name: 'Per-object wander', expr: 'value + noise(frame / 12 + seed) * amount' },
  { name: 'Start after frame 48', expr: 'frame < 48 ? 0 : (frame - 48) / 24' },
  { name: 'A quarter second late', expr: 'valueAt(time - 0.25)' },
  { name: 'Ripple along the line', expr: 'value * (1 + 0.3 * sin(u * 20 - time * 6))' },
  { name: 'Step every 4 frames', expr: 'value + floor(frame / 4) % 2' },
];

const KEY = 'pd.expressionPresets.v1';

export function loadUserPresets(): ExpressionPreset[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((p) => p && typeof p.name === 'string' && typeof p.expr === 'string') : [];
  } catch {
    return [];
  }
}

export function saveUserPreset(p: ExpressionPreset): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...loadUserPresets().filter((x) => x.name !== p.name), p]));
  } catch {
    /* storage unavailable */
  }
}
