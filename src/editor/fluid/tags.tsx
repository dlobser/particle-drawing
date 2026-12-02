/** Small fluid role tags for stroke rows (outliner) and the Effects list. */
import type { Stroke } from '../../core';
import { markedRole } from './commands';

export function FluidTag({ stroke }: { stroke: Stroke | undefined }) {
  const role = stroke ? markedRole(stroke) : 'none';
  if (role === 'none') return null;
  const emitter = role === 'emitter';
  return (
    <span title={emitter ? 'Fluid emitter' : 'Fluid wall'}
      style={{ fontSize: '0.75em', padding: '0 4px', borderRadius: 3, marginLeft: 3, color: '#111', background: emitter ? '#ff9a3c' : '#ff5a5a' }}>
      {emitter ? 'emit' : 'wall'}
    </span>
  );
}
