import { describe, expect, it } from 'vitest';
import '../properties';
import { activeRange, activityAt, readActivity, type ActivitySpec } from './activity';

const spec = (o: Partial<ActivitySpec> = {}): ActivitySpec => ({ enabled: true, start: -1, end: -1, fadeIn: 0, fadeOut: 0, ...o });

describe('effect activity', () => {
  it('defaults: on for the whole project, following the project length', () => {
    const a = readActivity({}, 'node:force');
    expect(a).toEqual(spec());
    for (const t of [0, 120, 239]) expect(activityAt(a, t, 240).factor).toBe(1);
    expect(activityAt(a, 479, 480).factor).toBe(1);
    expect(activeRange(a, 480)).toEqual([0, 479]);
  });

  it('range 40..120 with 10-frame fades', () => {
    const a = spec({ start: 40, end: 120, fadeIn: 10, fadeOut: 10 });
    const f = (t: number) => activityAt(a, t, 240);
    expect(f(30)).toEqual({ factor: 0, state: 'off', reason: 'before' });
    expect(f(45)).toEqual({ factor: 0.5, state: 'fading', reason: 'fadeIn' });
    expect(f(80)).toEqual({ factor: 1, state: 'on', reason: null });
    expect(f(115)).toEqual({ factor: 0.5, state: 'fading', reason: 'fadeOut' });
    expect(f(130)).toEqual({ factor: 0, state: 'off', reason: 'after' });
  });

  it('no fades: the end frame is inclusive; disabled wins', () => {
    const a = spec({ start: 10, end: 20 });
    expect(activityAt(a, 20, 240).factor).toBe(1);
    expect(activityAt(a, 20.5, 240).factor).toBe(1);
    expect(activityAt(a, 21, 240).factor).toBe(0);
    expect(activityAt({ ...a, enabled: false }, 15, 240)).toEqual({ factor: 0, state: 'off', reason: 'disabled' });
  });

  it('reads stored fields and the feedback prefix', () => {
    expect(readActivity({ enabled: false, activeStart: 5, fadeOut: 3 }, 'node:force')).toEqual(spec({ enabled: false, start: 5, fadeOut: 3 }));
    expect(readActivity({ feedback: { activeEnd: 50 } }, 'layer', 'feedback.').end).toBe(50);
  });
});
