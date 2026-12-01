import { describe, expect, it } from 'vitest';
import { evalNumberExpression } from './mathExpr';

describe('number field maths', () => {
  it('parses plain numbers and expressions', () => {
    expect(evalNumberExpression('12.5', 0)).toBe(12.5);
    expect(evalNumberExpression('2*(3+4)', 0)).toBe(14);
    expect(evalNumberExpression('-3', 10)).toBe(-3);
    expect(evalNumberExpression('1e2', 0)).toBe(100);
  });
  it('applies leading operators to the current value', () => {
    expect(evalNumberExpression('*2', 5)).toBe(10);
    expect(evalNumberExpression('+10', 5)).toBe(15);
    expect(evalNumberExpression('/4', 8)).toBe(2);
    expect(evalNumberExpression('- 1', 8)).toBe(7);
  });
  it('rejects junk', () => {
    expect(evalNumberExpression('abc', 1)).toBeNull();
    expect(evalNumberExpression('2+', 1)).toBeNull();
    expect(evalNumberExpression('alert(1)', 1)).toBeNull();
  });
});
