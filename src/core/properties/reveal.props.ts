/**
 * Draw-on (spec "drawon"). Owner "stroke", paths under `reveal`. Evaluated per dot / per fragment on
 * the GPU (engine/reveal). Distances are normalised arc length unless `reveal.absolute` is on.
 * `reveal.shapeTargets` is an array per spec (["width", "opacity", ...]); the inspector edits it as
 * text ("width opacity"), and readers accept both forms.
 */
import { markDynamic, registerProperties } from './registry';

const G = 'Draw-on';
export const REVEAL_SHAPE_TARGETS = ['width', 'opacity', 'scatter', 'density', 'dotSize'] as const;

registerProperties(markDynamic('drawon', [
  {
    owner: 'stroke', path: 'reveal.mode', label: 'Mode', type: 'enum', default: 'whole', keyable: false, group: G,
    options: [{ value: 'whole', label: 'Whole line' }, { value: 'segment', label: 'Segment' }],
  },
  { owner: 'stroke', path: 'reveal.head', label: 'Head', type: 'number', default: 1, min: 0, softMax: 1.5, step: 0.005, keyable: true, group: G,
    description: 'Head position along the line. Segment mode leaves the line as head goes from 1 to 1 + segment length.' },
  { owner: 'stroke', path: 'reveal.segLength', label: 'Segment length', type: 'number', default: 0.3, min: 0, softMax: 1, step: 0.005, keyable: true, group: G },
  { owner: 'stroke', path: 'reveal.absolute', label: 'Lengths in units', type: 'boolean', default: false, keyable: false, group: G,
    description: 'Segment length, shape length and tail fade in units instead of normalised length.' },
  {
    owner: 'stroke', path: 'reveal.direction', label: 'Direction', type: 'enum', default: 'forward', keyable: false, group: G,
    options: [
      { value: 'forward', label: 'Forward' }, { value: 'reverse', label: 'Reverse' },
      { value: 'fromCenter', label: 'From centre' }, { value: 'toCenter', label: 'To centre' },
    ],
  },
  { owner: 'stroke', path: 'reveal.center', label: 'Centre', type: 'number', default: 0.5, min: 0, max: 1, keyable: true, group: G,
    description: 'Point on the line used by From centre / To centre.' },
  { owner: 'stroke', path: 'reveal.shape', label: 'Shape (tail to head)', type: 'curve', default: { keys: [[0, 1, 0, 0], [1, 1, 0, 0]] }, keyable: false, group: G },
  { owner: 'stroke', path: 'reveal.shapeLength', label: 'Shape length', type: 'number', default: 0.3, min: 0, softMax: 1, step: 0.005, keyable: true, group: G,
    description: 'Whole mode: how far behind the head the shape curve applies.' },
  { owner: 'stroke', path: 'reveal.shapeTargets', label: 'Shape targets', type: 'string', default: ['width'], keyable: false, group: G,
    description: 'Any of: width opacity scatter density dotSize' },
  { owner: 'stroke', path: 'reveal.tailFade', label: 'Tail fade', type: 'number', default: 0.02, min: 0, softMax: 0.2, step: 0.001, keyable: true, group: G },
]));
