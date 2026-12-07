/**
 * Group reveal (spec "drawon": "a group can carry its own head that drives its children in
 * sequence"). Owner "node:group", paths under `reveal`. Evaluated in engine/evaluate.ts: the group's
 * head (0..1) runs through its strokes (drawn order, nested groups included) one after another;
 * each stroke's own draw-on head is multiplied by its share. Retiming a word = two keys on the group.
 */
import { markDynamic, registerProperties } from './registry';

const G = 'Group reveal';

registerProperties(markDynamic('drawon', [
  { owner: 'node:group', path: 'reveal.head', label: 'Head', type: 'number', default: 1, min: 0, max: 1, step: 0.005, keyable: true, group: G,
    description: 'Progress through the group: 0 = nothing drawn, 1 = every stroke drawn. Key it to draw the group on.' },
  { owner: 'node:group', path: 'reveal.overlap', label: 'Overlap', type: 'number', default: 0, min: 0, max: 0.95, step: 0.01, keyable: true, group: G,
    description: '0 = one stroke after another; higher values start the next stroke before the previous one ends.' },
  {
    owner: 'node:group', path: 'reveal.order', label: 'Order', type: 'enum', default: 'drawn', keyable: false, group: G,
    options: [{ value: 'drawn', label: 'Order drawn' }, { value: 'reverse', label: 'Reverse' }],
  },
]));
