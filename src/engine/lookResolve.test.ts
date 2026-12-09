/** Image cache Look hash input (lookResolve.ts lookRenderJson): sound styles do not affect the picture. */
import { describe, expect, it } from 'vitest';
import type { Look } from '../core';
import { createSoundStyle } from '../core/sound';
import { lookRenderJson } from './lookResolve';

describe('lookRenderJson', () => {
  const look = (): Look => ({ id: 'lk1', name: 'L', styles: [{ type: 'line', width: 2 }, createSoundStyle({ level: 0.5 }), { type: 'particles' }] });

  it('ignores sound style parameters and their enabled flag', () => {
    const a = look();
    const b = look();
    Object.assign(b.styles[1], { level: 2, note: 30, enabled: false, map: {} });
    expect(lookRenderJson(b)).toBe(lookRenderJson(a));
  });

  it('still follows drawn style changes and style order', () => {
    const a = look();
    const b = look();
    (b.styles[0] as Record<string, unknown>).width = 3;
    expect(lookRenderJson(b)).not.toBe(lookRenderJson(a));
    const c = look();
    c.styles.splice(1, 1); // removing the sound style shifts the particles style's index
    expect(lookRenderJson(c)).not.toBe(lookRenderJson(a));
  });

  it('is plain JSON of the Look when there is no sound style', () => {
    const l: Look = { id: 'x', name: 'n', styles: [{ type: 'line' }] };
    expect(lookRenderJson(l)).toBe(JSON.stringify(l));
  });
});
