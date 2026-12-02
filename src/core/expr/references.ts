/**
 * References inside expressions. The stored form names objects by id (`@id`) so renames never
 * break a formula; the field shows them by name (`"Swirl 1"`). Conversion rewrites tokens in
 * place, so the user's spacing and wording are kept.
 */
import { parseCached, tokenize, walk, type Expr } from './parse';

export interface ExprReference {
  fn: 'prop' | 'audio';
  /** Object / audio track id (stored form) or name (not resolved). */
  object: string;
  byName: boolean;
  /** Property path for prop(), signal for audio(). Undefined when computed. */
  path?: string;
}

const REF_FNS = new Set(['prop', 'audio']);

/** Static references of a parsed expression (literal arguments only). */
export function expressionReferences(src: string | Expr): ExprReference[] {
  let ast: Expr;
  try {
    ast = typeof src === 'string' ? parseCached(src) : src;
  } catch {
    return [];
  }
  const out: ExprReference[] = [];
  walk(ast, (n) => {
    if (n.k !== 'call' || !REF_FNS.has(n.name) || !n.args.length) return;
    const a = n.args[0], b = n.args[1];
    const path = b && b.k === 'str' ? b.v : n.name === 'audio' && !b ? 'level' : undefined;
    if (a.k === 'ref') out.push({ fn: n.name as 'prop', object: a.id, byName: false, path });
    else if (a.k === 'str') out.push({ fn: n.name as 'prop', object: a.v, byName: true, path });
  });
  return out;
}

/** True when the formula uses a name (variable or function) anywhere. */
export function expressionUses(src: string, name: string): boolean {
  try {
    let hit = false;
    walk(parseCached(src), (n) => {
      if ((n.k === 'name' || n.k === 'call') && ('name' in n ? n.name : '') === name) hit = true;
    });
    return hit;
  } catch {
    return false;
  }
}

/**
 * Display -> stored: first arguments of prop()/audio() written as names become `@id` when the name
 * resolves. Unresolved names stay as text (they show an error when evaluated).
 */
export function toStoredExpression(display: string, resolve: (fn: 'prop' | 'audio', name: string) => string | undefined): string {
  let toks;
  try {
    toks = tokenize(display);
  } catch {
    return display;
  }
  let out = '';
  let last = 0;
  for (let i = 0; i + 2 < toks.length; i++) {
    const f = toks[i], open = toks[i + 1], arg = toks[i + 2], after = toks[i + 3];
    if (f.kind !== 'name' || !REF_FNS.has(f.text) || open.text !== '(' || arg.kind !== 'str') continue;
    if (!after || (after.text !== ',' && after.text !== ')')) continue;
    const id = resolve(f.text as 'prop', arg.value as string);
    if (!id) continue;
    out += display.slice(last, arg.at) + '@' + id;
    last = arg.end;
  }
  return out + display.slice(last);
}

/** Stored -> display: `@id` becomes the quoted current name (unknown ids stay as `@id`). */
export function toDisplayExpression(stored: string, nameOf: (id: string) => string | undefined): string {
  let toks;
  try {
    toks = tokenize(stored);
  } catch {
    return stored;
  }
  let out = '';
  let last = 0;
  for (const t of toks) {
    if (t.kind !== 'ref') continue;
    const name = nameOf(t.value as string);
    if (name === undefined) continue;
    out += stored.slice(last, t.at) + JSON.stringify(name);
    last = t.end;
  }
  return out + stored.slice(last);
}
