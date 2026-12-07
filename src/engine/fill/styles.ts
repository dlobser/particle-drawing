/** Which Look styles a fill draws (engine/styles/fill.style.ts is the `fill` style). */
import type { Look, LookStyle } from '../../core/types';

export const FILL_STYLE = 'fill';
const DEFAULT_FILL: LookStyle = { type: FILL_STYLE };

/** The Look's fill styles, or one default solid fill style when it has none. */
export function fillStylesOf(look: Look): LookStyle[] {
  const own = look.styles.filter((s) => s.type === FILL_STYLE);
  return own.length ? own : [DEFAULT_FILL];
}
