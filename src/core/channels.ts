/**
 * Stroke output channels (spec section "brush": output channel table).
 * Stored channel curves hold final values (e.g. width in units). A missing channel reads as its
 * neutral default below, except width/opacity which every stroke stores at pen-up.
 */
export type CombineMode = 'multiply' | 'add' | 'min' | 'max' | 'replace';

export interface ChannelInfo {
  id: string;
  label: string;
  unit: string;
  /** Value when the stroke has no curve for this channel. */
  neutral: number;
  /** Default mode for a dynamics cell driving this output. */
  mode: CombineMode;
}

export const CHANNELS: ChannelInfo[] = [
  { id: 'width', label: 'Width', unit: 'units', neutral: 8, mode: 'multiply' },
  { id: 'hue', label: 'Hue', unit: 'deg', neutral: 0, mode: 'add' },
  { id: 'saturation', label: 'Saturation', unit: 'x', neutral: 1, mode: 'multiply' },
  { id: 'brightness', label: 'Brightness', unit: 'x', neutral: 1, mode: 'multiply' },
  { id: 'opacity', label: 'Opacity', unit: '0-1', neutral: 1, mode: 'multiply' },
  { id: 'scatter', label: 'Scatter', unit: 'units', neutral: 0, mode: 'add' },
  { id: 'density', label: 'Density', unit: 'x', neutral: 1, mode: 'multiply' },
  { id: 'dotSize', label: 'Dot size', unit: 'x', neutral: 1, mode: 'multiply' },
  { id: 'profileMix', label: 'Profile mix', unit: 'A-B', neutral: 0, mode: 'replace' },
  { id: 'jitter', label: 'Jitter', unit: 'x', neutral: 1, mode: 'multiply' },
  { id: 'smear', label: 'Smear', unit: 'x', neutral: 1, mode: 'multiply' },
  { id: 'user1', label: 'User 1', unit: '', neutral: 0, mode: 'replace' },
  { id: 'user2', label: 'User 2', unit: '', neutral: 0, mode: 'replace' },
  { id: 'user3', label: 'User 3', unit: '', neutral: 0, mode: 'replace' },
  { id: 'user4', label: 'User 4', unit: '', neutral: 0, mode: 'replace' },
];

export const CHANNEL_IDS = CHANNELS.map((c) => c.id);
export const channelInfo = (id: string) => CHANNELS.find((c) => c.id === id);
export const channelNeutral = (id: string) => channelInfo(id)?.neutral ?? 0;

export function combine(mode: CombineMode, acc: number, v: number): number {
  switch (mode) {
    case 'multiply': return acc * v;
    case 'add': return acc + v;
    case 'min': return Math.min(acc, v);
    case 'max': return Math.max(acc, v);
    case 'replace': return v;
  }
}
