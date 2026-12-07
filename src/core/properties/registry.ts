/**
 * Property registry: every editable property declared once. Inspector rows, animation track
 * lists, presets and Forge pins are generated from it.
 *
 * owner names which kind of object a property lives on:
 *   "stroke", "settings", "curve", "node" (all nodes), "node:<type>", "style:<styleType>", "layer"
 * path is relative to that object (for style:* it is relative to the style object inside a Look).
 */
import { createRegistry } from '../registry';
import type { DynamicFeature } from '../simpleMode';

export type PropertyType =
  | 'number' | 'int' | 'boolean' | 'color' | 'enum' | 'string' | 'vec3'
  /** inline Curve1D value */
  | 'curve'
  /** id of a shared curve asset (doc.curves) */
  | 'curveRef'
  /** id of an asset (doc.assets) or a built-in name */
  | 'assetRef';

export interface PropertyDef {
  owner: string;
  path: string;
  label: string;
  type: PropertyType;
  default: unknown;
  min?: number;
  max?: number;
  /** Slider range when min/max are open-ended. */
  softMin?: number;
  softMax?: number;
  step?: number;
  unit?: string;
  options?: { value: string; label: string }[];
  /** Can be animated with a track. */
  keyable: boolean;
  /** Inspector grouping and order. */
  group?: string;
  order?: number;
  description?: string;
  /** Belongs to a dynamic feature: hidden from the Inspector / Look panels in simple mode (core/simpleMode.ts). */
  dynamic?: DynamicFeature;
}

/**
 * Mark property declarations as belonging to a dynamic feature (hidden in simple mode); with `only`,
 * just the ones it accepts.
 */
export function markDynamic(feature: DynamicFeature, defs: PropertyDef[], only?: (d: PropertyDef) => boolean): PropertyDef[] {
  return defs.map((d) => (!only || only(d) ? { ...d, dynamic: d.dynamic ?? feature } : d));
}

interface Entry extends PropertyDef {
  id: string;
}

const registry = createRegistry<Entry>('property');

export const propertyKey = (owner: string, path: string) => `${owner}|${path}`;

export function registerProperties(defs: PropertyDef[]): void {
  defs.forEach((d, i) => registry.register({ ...d, order: d.order ?? i, id: propertyKey(d.owner, d.path) }));
}

export function getProperty(owner: string, path: string): PropertyDef | undefined {
  return registry.get(propertyKey(owner, path));
}

export function listProperties(owner: string): PropertyDef[] {
  return registry.all().filter((p) => p.owner === owner);
}

export function allProperties(): PropertyDef[] {
  return registry.all();
}

export const onPropertiesChanged = registry.onChange;

/** Fill missing registered properties of `owner` on obj with their defaults (non-destructive). */
export function applyDefaults(owner: string, obj: Record<string, unknown>): Record<string, unknown> {
  for (const p of listProperties(owner)) {
    const parts = p.path.split('.');
    let cur: Record<string, unknown> = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) cur[parts[i]] = {};
      cur = cur[parts[i]] as Record<string, unknown>;
    }
    const last = parts[parts.length - 1];
    if (cur[last] === undefined) cur[last] = structuredClone(p.default);
  }
  return obj;
}

/** Clamp/round a value according to its definition. */
export function coerceValue(def: PropertyDef, v: unknown): unknown {
  if (def.type === 'number' || def.type === 'int') {
    let n = Number(v);
    if (!Number.isFinite(n)) n = Number(def.default);
    if (def.type === 'int') n = Math.round(n);
    if (def.min !== undefined) n = Math.max(def.min, n);
    if (def.max !== undefined) n = Math.min(def.max, n);
    return n;
  }
  if (def.type === 'boolean') return Boolean(v);
  return v;
}
