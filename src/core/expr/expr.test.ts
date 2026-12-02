import { describe, expect, it } from 'vitest';
import {
  evaluateExpression, expressionError, expressionReferences, parseExpression, toDisplayExpression, toStoredExpression, tokenize, type ExprEnv,
} from './index';

const env = (vars: ExprEnv['vars'] = {}, extra: Partial<ExprEnv> = {}): ExprEnv => ({ vars: { time: 2, frame: 48, fps: 24, value: 10, base: 10, ...vars }, ...extra });
const ev = (s: string, e = env()) => evaluateExpression(s, e);

describe('expression parser', () => {
  it('tokenizes numbers, names, strings and refs', () => {
    const t = tokenize('a1 + .5e1 * "x y" @nd_1');
    expect(t.map((x) => x.kind)).toEqual(['name', 'op', 'num', 'op', 'str', 'ref', 'end']);
    expect(t[2].value).toBe(5);
    expect(t[4].value).toBe('x y');
    expect(t[5].value).toBe('nd_1');
  });
  it('respects precedence and associativity', () => {
    expect(ev('1 + 2 * 3')).toBe(7);
    expect(ev('(1 + 2) * 3')).toBe(9);
    expect(ev('2 ^ 3 ^ 2')).toBe(512);
    expect(ev('-2 ^ 2')).toBe(-4);
    expect(ev('10 - 4 - 3')).toBe(3);
    expect(ev('7 % 3')).toBe(1);
    expect(ev('1 < 2 && 3 > 2')).toBe(1);
    expect(ev('!0 || 0')).toBe(1);
  });
  it('evaluates the ternary and comparisons', () => {
    expect(ev('frame < 48 ? 0 : (frame - 48) / 24')).toBe(0);
    expect(ev('frame < 48 ? 0 : (frame - 48) / 24', env({ frame: 72 }))).toBe(1);
    expect(ev('1 ? 2 : 3 ? 4 : 5')).toBe(2);
  });
  it('rejects anything that is not in the language', () => {
    expect(() => parseExpression('a.b')).toThrow(/not allowed/);
    expect(() => parseExpression('x = 1')).toThrow();
    expect(() => parseExpression('for(;;)')).toThrow();
    expect(() => parseExpression('[1]')).toThrow(/not allowed/);
    expect(() => parseExpression('1 +')).toThrow(/ends early/);
    expect(() => parseExpression('(1')).toThrow(/closing/);
    expect(() => parseExpression('')).toThrow(/empty/);
    expect(expressionError('constructor(1)')).toMatch(/not a known function/);
    expect(expressionError('window')).toMatch(/not a known name/);
    expect(expressionError('sin(1, 2)')).toMatch(/takes 1 value/);
    expect(expressionError('value + sin(time * 2) * 10')).toBeNull();
  });
  it('limits nesting depth', () => {
    expect(() => parseExpression('('.repeat(200) + '1' + ')'.repeat(200))).toThrow(/nested/);
  });
});

describe('expression evaluator', () => {
  it('reads the spec variables and maths', () => {
    expect(ev('value + sin(time * 2) * 10')).toBeCloseTo(10 + Math.sin(4) * 10);
    expect(ev('lerp(2, 30, ease(index / (count - 1)))', env({ index: 1, count: 3 }))).toBeCloseTo(16);
    expect(ev('clamp(5, 0, 1) + fract(1.25) + mod(-1, 3) + sign(-3) + abs(-2)')).toBeCloseTo(1 + 0.25 + 2 - 1 + 2);
    expect(ev('smoothstep(0, 1, 0.5)')).toBeCloseTo(0.5);
    expect(ev('pi')).toBeCloseTo(Math.PI);
    expect(ev('1 / 0')).toBe(0);
  });
  it('is deterministic: noise and random are seeded', () => {
    const a = ev('noise(frame / 12 + seed) * 4', env({ seed: 3 }));
    const b = ev('noise(frame / 12 + seed) * 4', env({ seed: 3 }));
    expect(a).toBe(b);
    expect(Math.abs(a)).toBeLessThanOrEqual(4);
    expect(ev('random(5)')).toBe(ev('random(5)'));
    expect(ev('random(5)')).not.toBe(ev('random(6)'));
    const r = ev('random(17)');
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThan(1);
  });
  it('calls the host for valueAt, prop, audio and marker', () => {
    const e = env({}, {
      valueAt: (s) => s * 100,
      prop: (o, p, byName) => (byName ? -1 : o === 'n1' && p === 'strength' ? 7 : 0),
      audio: (t, s) => (t === 'drums' && s === 'low' ? 0.5 : 0),
      marker: (n) => (n === 'hit' ? 3 : undefined),
      objects: { parent: 'n1' },
    });
    expect(ev('valueAt(time - 0.25)', e)).toBeCloseTo(175);
    expect(ev('prop(@n1, "strength") * -1', e)).toBe(-7);
    expect(ev('prop(parent, "strength")', e)).toBe(7);
    expect(ev('prop("Swirl 1", "strength")', e)).toBe(-1);
    expect(ev('audio("drums", "low") * 40', e)).toBe(20);
    expect(ev('marker("hit")', e)).toBe(3);
    expect(() => ev('marker("nope")', e)).toThrow(/no marker named "nope"/);
  });
  it('explains type errors in plain words', () => {
    expect(() => ev('"a" + 1')).toThrow(/needs a number/);
    expect(() => ev('parent * 2', env({}, { objects: { parent: 'x' } }))).toThrow(/prop\(object/);
    expect(() => ev('"x"')).toThrow(/text or an object/);
    expect(() => ev('prop(1, "a")', env({}, { prop: () => 0 }))).toThrow(/needs an object/);
  });
});

describe('expression references', () => {
  const names: Record<string, string> = { n1: 'Swirl 1', au1: 'drums' };
  const ids: Record<string, string> = { 'Swirl 1': 'n1', drums: 'au1' };
  it('stores references by id and shows them by name', () => {
    const display = 'prop("Swirl 1", "strength") * -1 + audio( "drums" , "low")';
    const stored = toStoredExpression(display, (_f, n) => ids[n]);
    expect(stored).toBe('prop(@n1, "strength") * -1 + audio( @au1 , "low")');
    expect(toDisplayExpression(stored, (id) => names[id])).toBe(display);
    // renamed object: display follows the new name
    expect(toDisplayExpression(stored, (id) => (id === 'n1' ? 'Spin' : names[id]))).toContain('prop("Spin", "strength")');
  });
  it('keeps unresolved names as text and lists references', () => {
    expect(toStoredExpression('prop("Nobody", "x")', () => undefined)).toBe('prop("Nobody", "x")');
    const refs = expressionReferences('prop(@n1, "strength") + prop("B", "x") + audio(@au1)');
    expect(refs).toEqual([
      { fn: 'prop', object: 'n1', byName: false, path: 'strength' },
      { fn: 'prop', object: 'B', byName: true, path: 'x' },
      { fn: 'audio', object: 'au1', byName: false, path: 'level' },
    ]);
  });
});
