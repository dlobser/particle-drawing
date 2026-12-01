/**
 * Typed maths for number fields: "12.5", "2*(3+4)", or relative to the current value with a leading
 * operator: "*2", "+10", "-5", "/4". Returns null if the text is not a valid expression. No eval().
 */
export function evalNumberExpression(text: string, current: number): number | null {
  const t = text.trim();
  if (!t) return null;
  if (/^[*/+]/.test(t) || (/^-\s*\d/.test(t) && /^-\s/.test(t))) {
    const r = parse(`${current}${t}`);
    return r;
  }
  return parse(t);
}

function parse(src: string): number | null {
  let i = 0;
  const peek = () => src[i];
  const skip = () => {
    while (src[i] === ' ') i++;
  };
  const num = (): number | null => {
    skip();
    if (peek() === '(') {
      i++;
      const v = expr();
      skip();
      if (peek() !== ')') return null;
      i++;
      return v;
    }
    if (peek() === '-') {
      i++;
      const v = num();
      return v === null ? null : -v;
    }
    const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const term = (): number | null => {
    let v = num();
    for (;;) {
      if (v === null) return null;
      skip();
      const op = peek();
      if (op !== '*' && op !== '/') return v;
      i++;
      const r = num();
      if (r === null) return null;
      v = op === '*' ? v * r : v / r;
    }
  };
  const expr = (): number | null => {
    let v = term();
    for (;;) {
      if (v === null) return null;
      skip();
      const op = peek();
      if (op !== '+' && op !== '-') return v;
      i++;
      const r = term();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
  };
  const v = expr();
  skip();
  if (v === null || i !== src.length || !Number.isFinite(v)) return null;
  return v;
}
