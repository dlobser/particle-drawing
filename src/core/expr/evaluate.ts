/**
 * Direct AST evaluation of expressions (no code generation). Every name and function is
 * whitelisted here; anything else is a plain-words error. Randomness is seeded, so the same inputs
 * always give the same value.
 */
import { hash01, hashInts } from '../random';
import { ExprError, parseCached, walk, type Expr } from './parse';

/** Values flowing through an expression: numbers, strings (names, paths) and object references. */
export type Value = number | string | { ref: string | null };

/** Variables of the spec table. */
export const EXPR_VARIABLES = [
  'time', 'frame', 'fps', 'duration',
  'value', 'base',
  'index', 'count', 'seed', 'u', 'length', 'age', 'head', 'amount',
  'pi', 'e',
] as const;
/** Object-valued names (use with prop()). */
export const EXPR_OBJECT_NAMES = ['parent', 'camera', 'self'] as const;

type Fn = { args: [number, number]; run: (a: number[]) => number };
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
const smooth = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** Smooth 1D value noise in -1..1 with a fixed seed (Perlin-style fade, hashed lattice). */
export function noise1(x: number, seed = 0x2545f491): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash01(seed, i | 0), b = hash01(seed, (i + 1) | 0);
  const t = f * f * f * (f * (f * 6 - 15) + 10);
  return (a + (b - a) * t) * 2 - 1;
}

/** Hash of a real number to 0..1 (random(x)): same x, same value. */
export function random1(x: number, seed = 0x68e31da4): number {
  const q = Math.round(x * 4096);
  return hash01(seed, q | 0, Math.floor(q / 4294967296));
}

const MATH: Record<string, Fn> = Object.assign(Object.create(null) as Record<string, Fn>, {
  sin: { args: [1, 1], run: (a) => Math.sin(a[0]) },
  cos: { args: [1, 1], run: (a) => Math.cos(a[0]) },
  tan: { args: [1, 1], run: (a) => Math.tan(a[0]) },
  asin: { args: [1, 1], run: (a) => Math.asin(clamp(a[0], -1, 1)) },
  acos: { args: [1, 1], run: (a) => Math.acos(clamp(a[0], -1, 1)) },
  atan: { args: [1, 1], run: (a) => Math.atan(a[0]) },
  atan2: { args: [2, 2], run: (a) => Math.atan2(a[0], a[1]) },
  abs: { args: [1, 1], run: (a) => Math.abs(a[0]) },
  min: { args: [1, 16], run: (a) => Math.min(...a) },
  max: { args: [1, 16], run: (a) => Math.max(...a) },
  clamp: { args: [3, 3], run: (a) => clamp(a[0], Math.min(a[1], a[2]), Math.max(a[1], a[2])) },
  lerp: { args: [3, 3], run: (a) => a[0] + (a[1] - a[0]) * a[2] },
  smoothstep: {
    args: [3, 3],
    run: (a) => (a[1] === a[0] ? (a[2] < a[0] ? 0 : 1) : smooth((a[2] - a[0]) / (a[1] - a[0]))),
  },
  floor: { args: [1, 1], run: (a) => Math.floor(a[0]) },
  ceil: { args: [1, 1], run: (a) => Math.ceil(a[0]) },
  round: { args: [1, 1], run: (a) => Math.round(a[0]) },
  fract: { args: [1, 1], run: (a) => a[0] - Math.floor(a[0]) },
  mod: { args: [2, 2], run: (a) => (a[1] === 0 ? 0 : a[0] - a[1] * Math.floor(a[0] / a[1])) },
  pow: { args: [2, 2], run: (a) => Math.pow(a[0], a[1]) },
  sqrt: { args: [1, 1], run: (a) => Math.sqrt(Math.max(0, a[0])) },
  exp: { args: [1, 1], run: (a) => Math.exp(a[0]) },
  log: { args: [1, 1], run: (a) => (a[0] > 0 ? Math.log(a[0]) : 0) },
  sign: { args: [1, 1], run: (a) => Math.sign(a[0]) },
  noise: { args: [1, 2], run: (a) => noise1(a[0], a.length > 1 ? hashInts(Math.round(a[1])) : undefined) },
  random: { args: [1, 2], run: (a) => random1(a[0], a.length > 1 ? hashInts(Math.round(a[1]), 7) : undefined) },
  ease: { args: [1, 1], run: (a) => smooth(a[0]) },
} satisfies Record<string, Fn>);

/** Functions that reach outside the expression. Arity [min, max]. */
const WORLD: Record<string, [number, number]> = Object.assign(Object.create(null) as Record<string, [number, number]>, {
  valueAt: [1, 1],
  prop: [2, 2],
  audio: [1, 2],
  marker: [1, 1],
});

export const EXPR_FUNCTIONS = [...Object.keys(MATH), ...Object.keys(WORLD)];

/** Everything an expression may read. Unset hooks make the matching function an error. */
export interface ExprEnv {
  vars: Partial<Record<(typeof EXPR_VARIABLES)[number], number>>;
  objects?: Partial<Record<(typeof EXPR_OBJECT_NAMES)[number], string | null>>;
  /** This property at another time (seconds). */
  valueAt?(seconds: number): number;
  /** Another property: object id (or a name the host resolves), path. */
  prop?(object: string, path: string, byName: boolean): number;
  /** Audio signal of a track (id or name) at the current time. */
  audio?(track: string, signal: string, byName: boolean): number;
  /** Time in seconds of a named marker, undefined if there is none. */
  marker?(name: string): number | undefined;
}

/** Statically check names and arity so errors show as soon as the formula is typed. */
export function checkExpression(e: Expr): void {
  walk(e, (n) => {
    if (n.k === 'name') {
      if (!(EXPR_VARIABLES as readonly string[]).includes(n.name) && !(EXPR_OBJECT_NAMES as readonly string[]).includes(n.name)) {
        throw new ExprError(`"${n.name}" is not a known name`, n.at);
      }
    } else if (n.k === 'call') {
      const ar = MATH[n.name]?.args ?? WORLD[n.name];
      if (!ar) throw new ExprError(`"${n.name}" is not a known function`, n.at);
      if (n.args.length < ar[0] || n.args.length > ar[1]) {
        const want = ar[0] === ar[1] ? `${ar[0]}` : `${ar[0]} to ${ar[1]}`;
        throw new ExprError(`${n.name}() takes ${want} value${ar[1] === 1 ? '' : 's'}, not ${n.args.length}`, n.at);
      }
    }
  });
}

const num = (v: Value, what: string): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') throw new ExprError(`${what} needs a number, not the text "${v}"`);
  throw new ExprError(`${what} needs a number, not an object (use prop(object, "path"))`);
};

export function evalExpr(e: Expr, env: ExprEnv): Value {
  switch (e.k) {
    case 'num':
      return e.v;
    case 'str':
      return e.v;
    case 'ref':
      return { ref: e.id };
    case 'name': {
      if ((EXPR_OBJECT_NAMES as readonly string[]).includes(e.name)) {
        const id = env.objects?.[e.name as 'parent'];
        return { ref: id ?? null };
      }
      if (e.name === 'pi') return Math.PI;
      if (e.name === 'e') return Math.E;
      const v = env.vars[e.name as 'time'];
      if (v === undefined) throw new ExprError(`"${e.name}" has no value here`, e.at);
      return v;
    }
    case 'unary': {
      const a = num(evalExpr(e.a, env), `"${e.op}"`);
      return e.op === '-' ? -a : e.op === '+' ? a : a ? 0 : 1;
    }
    case 'cond':
      return num(evalExpr(e.c, env), 'The condition before "?"') ? evalExpr(e.a, env) : evalExpr(e.b, env);
    case 'bin': {
      if (e.op === '&&') return num(evalExpr(e.a, env), '"&&"') ? (num(evalExpr(e.b, env), '"&&"') ? 1 : 0) : 0;
      if (e.op === '||') return num(evalExpr(e.a, env), '"||"') ? 1 : num(evalExpr(e.b, env), '"||"') ? 1 : 0;
      const what = `"${e.op}"`;
      const a = num(evalExpr(e.a, env), what), b = num(evalExpr(e.b, env), what);
      switch (e.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b === 0 ? 0 : a / b;
        case '%': return b === 0 ? 0 : a - b * Math.floor(a / b);
        case '^': return Math.pow(a, b);
        case '<': return a < b ? 1 : 0;
        case '<=': return a <= b ? 1 : 0;
        case '>': return a > b ? 1 : 0;
        case '>=': return a >= b ? 1 : 0;
        case '==': return Math.abs(a - b) < 1e-9 ? 1 : 0;
        case '!=': return Math.abs(a - b) < 1e-9 ? 0 : 1;
      }
      return 0;
    }
    case 'call': {
      const m = MATH[e.name];
      if (m) return m.run(e.args.map((a, i) => num(evalExpr(a, env), `${e.name}() value ${i + 1}`)));
      switch (e.name) {
        case 'valueAt': {
          if (!env.valueAt) throw new ExprError('valueAt() is not available here', e.at);
          return env.valueAt(num(evalExpr(e.args[0], env), 'valueAt()'));
        }
        case 'prop': {
          if (!env.prop) throw new ExprError('prop() is not available here', e.at);
          const o = evalExpr(e.args[0], env);
          const path = evalExpr(e.args[1], env);
          if (typeof path !== 'string') throw new ExprError('prop() needs a property path in quotes, e.g. "strength"', e.at);
          if (typeof o === 'object') {
            if (!o.ref) throw new ExprError('prop(): that object does not exist here', e.at);
            return env.prop(o.ref, path, false);
          }
          if (typeof o === 'string') return env.prop(o, path, true);
          throw new ExprError('prop() needs an object first, e.g. prop("Swirl 1", "strength")', e.at);
        }
        case 'audio': {
          if (!env.audio) throw new ExprError('audio() is not available here', e.at);
          const tr = evalExpr(e.args[0], env);
          const sig = e.args[1] ? evalExpr(e.args[1], env) : 'level';
          if (typeof sig !== 'string') throw new ExprError('audio() needs a signal name in quotes, e.g. "low"', e.at);
          if (typeof tr === 'object') {
            if (!tr.ref) throw new ExprError('audio(): that track does not exist', e.at);
            return env.audio(tr.ref, sig, false);
          }
          if (typeof tr === 'string') return env.audio(tr, sig, true);
          throw new ExprError('audio() needs a track name in quotes, e.g. audio("drums", "low")', e.at);
        }
        case 'marker': {
          const n = evalExpr(e.args[0], env);
          if (typeof n !== 'string') throw new ExprError('marker() needs a marker name in quotes', e.at);
          const t = env.marker?.(n);
          if (t === undefined) throw new ExprError(`There is no marker named "${n}"`, e.at);
          return t;
        }
      }
      throw new ExprError(`"${e.name}" is not a known function`, e.at);
    }
  }
}

/** Parse (cached), check and evaluate to a finite number. Throws ExprError in plain words. */
export function evaluateExpression(src: string, env: ExprEnv): number {
  const ast = parseCached(src);
  checkExpression(ast);
  const v = evalExpr(ast, env);
  if (typeof v !== 'number') throw new ExprError('The formula gives text or an object, not a number');
  if (!Number.isFinite(v)) throw new ExprError('The formula gives no finite number (division or overflow)');
  return v;
}

/** Validate a formula without evaluating it: null when fine, else the plain-words error. */
export function expressionError(src: string): string | null {
  try {
    checkExpression(parseCached(src));
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
