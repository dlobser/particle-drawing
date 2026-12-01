/**
 * Validates documents against the published JSON Schema (docs/schema/particle-drawing.schema.json).
 * A small validator for the subset that schema uses (type, const, enum, required, properties,
 * additionalProperties (schema form), items, minItems/maxItems, minimum/exclusiveMinimum, minLength,
 * pattern, anyOf, $ref to #/$defs). No dependency.
 */
import schemaJson from '../../docs/schema/particle-drawing.schema.json';

export type JsonSchema = Record<string, unknown>;
export const DOCUMENT_SCHEMA = schemaJson as JsonSchema;

export interface SchemaError {
  path: string;
  message: string;
}

const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' && Number.isInteger(v) ? 'integer' : typeof v);

function typeMatches(v: unknown, t: string): boolean {
  const actual = typeOf(v);
  if (t === 'number') return actual === 'number' || actual === 'integer';
  return actual === t;
}

export function validateSchema(value: unknown, schema: JsonSchema = DOCUMENT_SCHEMA, maxErrors = 20): SchemaError[] {
  const root = schema;
  const errors: SchemaError[] = [];
  const resolve = (s: JsonSchema): JsonSchema => {
    let cur = s;
    for (let guard = 0; guard < 32 && typeof cur.$ref === 'string'; guard++) {
      const ref = cur.$ref as string;
      if (!ref.startsWith('#/')) throw new Error(`Unsupported $ref ${ref}`);
      let target: unknown = root;
      for (const part of ref.slice(2).split('/')) target = (target as Record<string, unknown>)?.[part];
      if (!target) throw new Error(`Unresolved $ref ${ref}`);
      cur = target as JsonSchema;
    }
    return cur;
  };
  const check = (v: unknown, s0: JsonSchema, path: string, out: SchemaError[]): void => {
    if (out.length >= maxErrors) return;
    const s = resolve(s0);
    const err = (message: string): void => {
      out.push({ path: path || '/', message });
    };
    if (s.anyOf) {
      const ok = (s.anyOf as JsonSchema[]).some((sub) => {
        const tmp: SchemaError[] = [];
        check(v, sub, path, tmp);
        return tmp.length === 0;
      });
      if (!ok) err('does not match any allowed form');
    }
    if ('const' in s && v !== s.const) return err(`must be ${JSON.stringify(s.const)}`);
    if (s.enum && !(s.enum as unknown[]).includes(v)) return err(`must be one of ${(s.enum as unknown[]).join(', ')}`);
    if (s.type) {
      const types = Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
      if (!types.some((t) => typeMatches(v, t))) return err(`must be ${types.join(' or ')} (is ${typeOf(v)})`);
    }
    if (typeof v === 'number') {
      if (typeof s.minimum === 'number' && v < s.minimum) err(`must be >= ${s.minimum}`);
      if (typeof s.exclusiveMinimum === 'number' && v <= s.exclusiveMinimum) err(`must be > ${s.exclusiveMinimum}`);
    }
    if (typeof v === 'string') {
      if (typeof s.minLength === 'number' && v.length < s.minLength) err(`must have at least ${s.minLength} characters`);
      if (typeof s.pattern === 'string' && !new RegExp(s.pattern).test(v)) err(`must match ${s.pattern}`);
    }
    if (Array.isArray(v)) {
      if (typeof s.minItems === 'number' && v.length < s.minItems) err(`must have at least ${s.minItems} items`);
      if (typeof s.maxItems === 'number' && v.length > s.maxItems) err(`must have at most ${s.maxItems} items`);
      if (s.items) v.forEach((item, i) => check(item, s.items as JsonSchema, `${path}/${i}`, out));
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      for (const r of (s.required as string[]) ?? []) if (!(r in o)) err(`missing required "${r}"`);
      const props = (s.properties as Record<string, JsonSchema>) ?? {};
      for (const [k, sub] of Object.entries(props)) if (k in o && o[k] !== undefined) check(o[k], sub, `${path}/${k}`, out);
      if (s.additionalProperties && typeof s.additionalProperties === 'object') {
        for (const k of Object.keys(o)) if (!(k in props)) check(o[k], s.additionalProperties as JsonSchema, `${path}/${k}`, out);
      }
    }
  };
  check(value, schema, '', errors);
  return errors;
}

export class SchemaValidationError extends Error {
  constructor(readonly errors: SchemaError[]) {
    super(`Project does not match the schema: ${errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}${errors.length > 5 ? ` (+${errors.length - 5} more)` : ''}`);
  }
}

/** Throws SchemaValidationError when the document does not validate. */
export function assertValidDocument(value: unknown): void {
  const errors = validateSchema(value);
  if (errors.length) throw new SchemaValidationError(errors);
}
