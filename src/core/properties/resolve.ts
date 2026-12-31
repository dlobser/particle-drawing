/** Map (document, target id, path) to the property definition that describes it. */
import { locate } from '../lookup';
import { getByPath } from '../path';
import type { Id, LookStyle, PDDocument, SceneNode } from '../types';
import { getProperty, type PropertyDef } from './registry';

export interface ResolvedProperty {
  /** Registry owner, e.g. "stroke" or "style:particles". */
  owner: string;
  /** Path relative to `container`. */
  localPath: string;
  /** The object the local path is relative to. */
  container: Record<string, unknown>;
  def?: PropertyDef;
}

export function resolveProperty(doc: PDDocument, target: Id, path: string): ResolvedProperty | undefined {
  const hit = locate(doc, target);
  if (!hit) return undefined;
  const obj = hit.object;
  switch (hit.collection) {
    case 'settings':
      return { owner: 'settings', localPath: path, container: obj, def: getProperty('settings', path) };
    case 'strokes':
      return { owner: 'stroke', localPath: path, container: obj, def: getProperty('stroke', path) };
    case 'layers':
      return { owner: 'layer', localPath: path, container: obj, def: getProperty('layer', path) };
    case 'clips':
      return { owner: 'clip', localPath: path, container: obj, def: getProperty('clip', path) };
    case 'curves':
      return { owner: 'curve', localPath: path, container: obj, def: getProperty('curve', path) };
    case 'nodes': {
      const type = (obj as SceneNode).type;
      const specific = getProperty(`node:${type}`, path);
      return { owner: specific ? `node:${type}` : 'node', localPath: path, container: obj, def: specific ?? getProperty('node', path) };
    }
    case 'looks': {
      const m = /^styles\.(\d+)\.(.+)$/.exec(path);
      if (m) {
        const style = getByPath(obj, `styles.${m[1]}`) as LookStyle | undefined;
        if (!style) return undefined;
        const owner = `style:${style.type}`;
        return { owner, localPath: m[2], container: style as Record<string, unknown>, def: getProperty(owner, m[2]) };
      }
      return { owner: 'look', localPath: path, container: obj, def: getProperty('look', path) };
    }
    default:
      return { owner: hit.collection, localPath: path, container: obj, def: getProperty(hit.collection, path) };
  }
}

/** Read a property value, falling back to its registered default. */
export function readProperty(doc: PDDocument, target: Id, path: string): unknown {
  const r = resolveProperty(doc, target, path);
  if (!r) return undefined;
  const v = getByPath(r.container, r.localPath);
  return v === undefined ? r.def?.default : v;
}

/** Read a param from any object using the registry default for `owner` when missing. */
export function readParam<T>(obj: Record<string, unknown>, owner: string, path: string): T {
  const v = getByPath(obj, path);
  if (v !== undefined) return v as T;
  return getProperty(owner, path)?.default as T;
}
