/**
 * A stroke's own transform (on top of its surface / group): keyable like a node's, one track per
 * component (`transform.t.0` ...). Registered so every key UI (key buttons, dope sheet, Curves tab,
 * drivers) resolves the same definition as for nodes. A stroke starts without a transform; editing one
 * part writes a whole transform (`keys/keying.ts editKeyable`) and a partly keyed one evaluates with
 * identity for the rest (`engine/evaluate.ts`, `completeTransform`).
 */
import { registerProperties } from './registry';

registerProperties([
  { owner: 'stroke', path: 'transform.t', label: 'Position', type: 'vec3', default: [0, 0, 0], keyable: true, group: 'Transform' },
  { owner: 'stroke', path: 'transform.r', label: 'Rotation', type: 'vec3', default: [0, 0, 0], unit: 'deg', keyable: true, group: 'Transform' },
  { owner: 'stroke', path: 'transform.s', label: 'Scale', type: 'vec3', default: [1, 1, 1], keyable: true, group: 'Transform' },
]);
