/**
 * Expression language (spec "drivers" > Expressions): a small, safe formula language.
 * Hand-written tokenizer + recursive-descent parser to an AST. No eval, no Function, no member
 * access, no loops, no assignment: the only nodes are numbers, strings, object references, names,
 * unary/binary operators, the ternary and calls to whitelisted functions.
 *
 *   = value + sin(time * 2) * 10
 *   = frame < 48 ? 0 : (frame - 48) / 24
 *   = prop(@nd_abc, "strength") * -1      // stored form: object references by id (@id)
 *   = prop("Swirl 1", "strength") * -1    // display form: the same reference shown by name
 *
 * Precedence (low to high): ?: , ||, &&, == !=, < <= > >=, + -, * / %, unary - + !, ^ (right assoc).
 */

export type Expr =
  | { k: 'num'; v: number; at: number }
  | { k: 'str'; v: string; at: number; end: number }
  | { k: 'ref'; id: string; at: number; end: number }
  | { k: 'name'; name: string; at: number }
  | { k: 'unary'; op: '-' | '+' | '!'; a: Expr; at: number }
  | { k: 'bin'; op: BinOp; a: Expr; b: Expr; at: number }
  | { k: 'cond'; c: Expr; a: Expr; b: Expr; at: number }
  | { k: 'call'; name: string; args: Expr[]; at: number };

export type BinOp = '+' | '-' | '*' | '/' | '%' | '^' | '<' | '<=' | '>' | '>=' | '==' | '!=' | '&&' | '||';

export type TokenKind = 'num' | 'str' | 'ref' | 'name' | 'op' | 'end';
export interface Token {
  kind: TokenKind;
  text: string;
  /** Decoded value: number for num, string for str / ref (the id) / name. */
  value: string | number;
  at: number;
  end: number;
}

export class ExprError extends Error {
  constructor(message: string, public at = -1) {
    super(message);
  }
}

const OPS = ['<=', '>=', '==', '!=', '&&', '||', '+', '-', '*', '/', '%', '^', '<', '>', '!', '?', ':', '(', ')', ','];
const MAX_LENGTH = 2000;
const MAX_DEPTH = 64;

export function tokenize(src: string): Token[] {
  if (src.length > MAX_LENGTH) throw new ExprError(`The formula is too long (over ${MAX_LENGTH} characters)`);
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    // number: 12, 1.5, .5, 1e-3
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ kind: 'num', text: m[0], value: Number(m[0]), at: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ kind: 'name', text: m[0], value: m[0], at: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if (c === '@') {
      const m = /^@[A-Za-z0-9_\-:]+/.exec(src.slice(i));
      if (!m) throw new ExprError('An object reference (@) needs an id after it', i);
      out.push({ kind: 'ref', text: m[0], value: m[0].slice(1), at: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) {
          s += src[j + 1];
          j += 2;
        } else s += src[j++];
      }
      if (j >= src.length) throw new ExprError('A quote is not closed', i);
      out.push({ kind: 'str', text: src.slice(i, j + 1), value: s, at: i, end: j + 1 });
      i = j + 1;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`"${c}" is not allowed in a formula`, i);
    out.push({ kind: 'op', text: op, value: op, at: i, end: i + op.length });
    i += op.length;
  }
  out.push({ kind: 'end', text: '', value: '', at: src.length, end: src.length });
  return out;
}

export function parseExpression(src: string): Expr {
  const toks = tokenize(src);
  let p = 0;
  let depth = 0;
  const peek = () => toks[p];
  const isOp = (t: Token, ...ops: string[]) => t.kind === 'op' && ops.includes(t.text);
  const expect = (op: string, what: string) => {
    const t = toks[p];
    if (!isOp(t, op)) throw new ExprError(t.kind === 'end' ? `The formula ends early: ${what}` : `Expected ${what} but found "${t.text}"`, t.at);
    p++;
  };
  const enter = () => {
    if (++depth > MAX_DEPTH) throw new ExprError('The formula is nested too deeply');
  };

  function ternary(): Expr {
    enter();
    const c = or();
    if (isOp(peek(), '?')) {
      const at = peek().at;
      p++;
      const a = ternary();
      expect(':', '":" for the other branch of "?"');
      const b = ternary();
      depth--;
      return { k: 'cond', c, a, b, at };
    }
    depth--;
    return c;
  }
  const binary = (next: () => Expr, ops: BinOp[]) => (): Expr => {
    let a = next();
    while (isOp(peek(), ...ops)) {
      const t = toks[p++];
      a = { k: 'bin', op: t.text as BinOp, a, b: next(), at: t.at };
    }
    return a;
  };
  function unary(): Expr {
    const t = peek();
    if (isOp(t, '-', '+', '!')) {
      p++;
      enter();
      const a = unary();
      depth--;
      return { k: 'unary', op: t.text as '-' | '+' | '!', a, at: t.at };
    }
    return power();
  }
  function power(): Expr {
    const a = primary();
    if (isOp(peek(), '^')) {
      const t = toks[p++];
      enter();
      const b = unary(); // right associative, binds tighter than unary minus on its left only
      depth--;
      return { k: 'bin', op: '^', a, b, at: t.at };
    }
    return a;
  }
  const mul = binary(unary, ['*', '/', '%']);
  const add = binary(mul, ['+', '-']);
  const cmp = binary(add, ['<', '<=', '>', '>=']);
  const eq = binary(cmp, ['==', '!=']);
  const and = binary(eq, ['&&']);
  const or = binary(and, ['||']);

  function primary(): Expr {
    const t = toks[p];
    if (t.kind === 'num') {
      p++;
      return { k: 'num', v: t.value as number, at: t.at };
    }
    if (t.kind === 'str') {
      p++;
      return { k: 'str', v: t.value as string, at: t.at, end: t.end };
    }
    if (t.kind === 'ref') {
      p++;
      return { k: 'ref', id: t.value as string, at: t.at, end: t.end };
    }
    if (t.kind === 'name') {
      p++;
      if (isOp(peek(), '(')) {
        p++;
        const args: Expr[] = [];
        if (!isOp(peek(), ')')) {
          for (;;) {
            args.push(ternary());
            if (isOp(peek(), ',')) {
              p++;
              continue;
            }
            break;
          }
        }
        expect(')', `")" to close ${t.text}(`);
        return { k: 'call', name: t.text, args, at: t.at };
      }
      return { k: 'name', name: t.text, at: t.at };
    }
    if (isOp(t, '(')) {
      p++;
      const e = ternary();
      expect(')', 'a closing ")"');
      return e;
    }
    if (t.kind === 'end') throw new ExprError(p === 0 ? 'The formula is empty' : 'The formula ends early', t.at);
    throw new ExprError(`Unexpected "${t.text}"`, t.at);
  }

  const e = ternary();
  if (peek().kind !== 'end') throw new ExprError(`Unexpected "${peek().text}" after the end of the formula`, peek().at);
  return e;
}

/** Parse cache: expressions are parsed once and evaluated many times. */
const cache = new Map<string, Expr | ExprError>();
export function parseCached(src: string): Expr {
  let hit = cache.get(src);
  if (!hit) {
    try {
      hit = parseExpression(src);
    } catch (e) {
      hit = e instanceof ExprError ? e : new ExprError(String((e as Error).message));
    }
    if (cache.size > 2000) cache.clear();
    cache.set(src, hit);
  }
  if (hit instanceof ExprError) throw hit;
  return hit;
}

/** Walk every node of an expression. */
export function walk(e: Expr, fn: (n: Expr) => void): void {
  fn(e);
  switch (e.k) {
    case 'unary':
      walk(e.a, fn);
      break;
    case 'bin':
      walk(e.a, fn);
      walk(e.b, fn);
      break;
    case 'cond':
      walk(e.c, fn);
      walk(e.a, fn);
      walk(e.b, fn);
      break;
    case 'call':
      e.args.forEach((a) => walk(a, fn));
      break;
  }
}
