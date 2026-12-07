/**
 * Echo (spec "echo" > Echo copies): a modifier on a stroke, group, surface or layer
 * that renders `count` copies. Copy k is evaluated at (frame - k x timeOffset), has the
 * chosen forces applied k x forceSteps more times, the transform applied k times (cumulative), its
 * head offset by k x revealOffset, and the `over` curves (x = copy index / count) applied.
 * Every number is keyable, including count (a fractional count fades the last copy in).
 */
import { markDynamic, registerProperties, type PropertyDef } from './registry';

const opts = (...v: [string, string][]) => v.map(([value, label]) => ({ value, label }));
const flat = (y: number) => ({ keys: [[0, y], [1, y]] });

function echoProps(owner: string): PropertyDef[] {
  const p = (path: string, label: string, type: PropertyDef['type'], def: unknown, extra: Partial<PropertyDef> = {}): PropertyDef =>
    ({ owner, path: `echo.${path}`, label, type, default: def, keyable: type === 'number' || type === 'vec3', group: 'Echo', ...extra });
  return [
    p('enabled', 'Echo', 'boolean', true, { keyable: true }),
    p('count', 'Copies', 'number', 8, { min: 0, max: 256, softMax: 32 }),
    p('timeOffset', 'Time offset', 'number', 4, { unit: 'fr', softMin: -24, softMax: 24 }),
    p('forceSteps', 'Force steps', 'number', 1, { min: 0, softMax: 8, step: 1 }),
    p('forces', 'Forces (ids)', 'string', '', { keyable: false, description: 'Empty = all forces that bend the stroke' }),
    p('transform.move', 'Move', 'vec3', [0, 0, 0]),
    p('transform.rotate', 'Rotate', 'number', 0, { unit: '°' }),
    p('transform.scale', 'Scale', 'number', 1, { softMin: 0.5, softMax: 1.5, step: 0.01 }),
    p('transform.pivot', 'Pivot', 'vec3', [0, 0, 0]),
    p('revealOffset', 'Draw-on offset', 'number', 0, { softMin: -0.5, softMax: 0.5, step: 0.01 }),
    p('order', 'Order', 'enum', 'behind', { options: opts(['behind', 'Behind'], ['inFront', 'In front']), keyable: false }),
    p('seedPerCopy', 'Own grain per copy', 'boolean', true, { keyable: false }),
    p('over.opacity', 'Opacity over copies', 'curve', { keys: [[0, 1], [1, 0.25]] }, { keyable: false }),
    p('over.width', 'Width over copies', 'curve', flat(1), { keyable: false }),
    p('over.hue', 'Hue shift over copies (°)', 'curve', flat(0), { keyable: false }),
    p('over.brightness', 'Brightness over copies', 'curve', flat(1), { keyable: false }),
    p('over.scatter', 'Scatter over copies', 'curve', flat(1), { keyable: false }),
    p('over.density', 'Density over copies', 'curve', flat(1), { keyable: false }),
  ];
}

registerProperties(markDynamic('echo', [
  ...echoProps('stroke'),
  ...echoProps('node:group'),
  ...echoProps('node:surface'),
  ...echoProps('layer'),
]));
