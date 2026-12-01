/**
 * Node type registry. Each src/core/nodes/*.node.ts registers one node type with its defaults.
 * Node-specific editable properties go in src/core/properties/<type>.props.ts with owner "node:<type>".
 */
import { newId } from '../ids';
import { createRegistry } from '../registry';
import { identityTransform, type SceneNode } from '../types';

export interface NodeTypeDef {
  /** The node's `type` string in the file. */
  id: string;
  label: string;
  order?: number;
  /** Type-specific default fields (everything except id/type/name/parent/transform). */
  defaults(): Record<string, unknown>;
  /** Whether other nodes or strokes may be parented under it. */
  canHaveChildren?: boolean;
}

export const nodeTypes = createRegistry<NodeTypeDef>('node type');

export function registerNodeType(def: NodeTypeDef): NodeTypeDef {
  return nodeTypes.register(def);
}

/** Create a node of a registered type with defaults, overridden by `fields`. */
export function createNode<T extends SceneNode = SceneNode>(type: string, fields: Partial<SceneNode> = {}): T {
  const def = nodeTypes.require(type);
  return {
    id: newId('n'),
    type,
    name: def.label,
    parent: null,
    transform: identityTransform(),
    ...def.defaults(),
    ...fields,
  } as T;
}
