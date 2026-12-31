import { describe, expect, it } from 'vitest';
import { allCommands, findConflicts, type Overrides } from './keymap';

const none: Overrides = { painter: {}, maya: {} };

describe('shipped keymaps', () => {
  it('the shipped keymaps have no conflicts', () => {
    const all = allCommands();
    const conflicts = [...findConflicts('painter', all, none), ...findConflicts('maya', all, none)].map(([id, o]) => `${id} vs ${o.join(',')}`);
    // Delete is shared on purpose by stroke delete and point delete (enabled() picks one);
    // Ctrl+C / X / V by the stroke clipboard, the timeline's cell clipboard and the clip clipboard (frames/clipContext.ts picks one)
    expect(conflicts.filter((c) => !/edit\.delete|points\.delete|(copy|cut|paste)(Strokes|Cells|Clips)/.test(c))).toEqual([]);
  });
});
