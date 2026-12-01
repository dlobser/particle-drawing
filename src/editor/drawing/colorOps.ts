/**
 * Ink colour operations. Colour A = brush colour (editor prefs), colour B and recent colours = drawing
 * prefs, swatches = project data `doc.settings.swatches` (RGBA[]), changed through commands (undo).
 */
import { SETTINGS_ID, setProperty, type RGBA } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { pushRecent, sameColor } from './color';
import { drawingPrefs } from './drawingState';

export const inkColor = (): RGBA => useEditor.getState().brush.color;

/** Set colour A. `final` adds it to the recent colours (not every step of a drag). */
export function setInk(c: RGBA, final = true): void {
  useEditor.getState().setBrush({ color: [...c] as RGBA });
  if (final) addRecent(c);
}

export function addRecent(c: RGBA): void {
  const p = drawingPrefs();
  if (p.recentColors[0] && sameColor(p.recentColors[0], c)) return;
  p.set({ recentColors: pushRecent(p.recentColors, c) });
}

export function swapColors(): void {
  const a = inkColor();
  const b = drawingPrefs().colorB;
  drawingPrefs().set({ colorB: [...a] as RGBA });
  useEditor.getState().setBrush({ color: [...b] as RGBA });
}

export function projectSwatches(): RGBA[] {
  const s = docStore.doc.settings.swatches;
  return Array.isArray(s) ? (s as RGBA[]) : [];
}

export function addSwatch(c: RGBA): void {
  const list = projectSwatches();
  if (list.some((x) => sameColor(x, c))) return;
  docStore.execute(setProperty(SETTINGS_ID, 'swatches', [...list, [...c]], 'Add swatch'));
}

export function removeSwatch(index: number): void {
  const list = projectSwatches().filter((_, i) => i !== index);
  docStore.execute(setProperty(SETTINGS_ID, 'swatches', list, 'Remove swatch'));
}
