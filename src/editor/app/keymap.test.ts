import { describe, expect, it, vi } from 'vitest';

// pure tests: keep the action / tool registries (and everything they import) out
vi.mock('../actions', () => ({ actions: { all: () => [] }, normaliseShortcut: (s: string) => s.toUpperCase(), eventShortcut: () => '' }));
vi.mock('../tools', () => ({ tools: { all: () => [] } }));
import { findConflicts, setForWorkspace, shortcutIn, type Command, type Overrides } from './keymap';

const none: Overrides = { painter: {}, maya: {} };
const cmd = (id: string, base: string, workspaces?: Command['workspaces']): Command => ({ id, kind: 'action', label: id, base, workspaces });

describe('keymaps per workspace', () => {
  it('Draw uses the painter set, the others the Maya set', () => {
    expect(setForWorkspace('draw')).toBe('painter');
    expect(setForWorkspace('animate')).toBe('maya');
  });

  it('resolves R and A differently per set, user overrides win', () => {
    expect(shortcutIn('painter', { id: 'tool:rotate-view', base: '' }, none)).toBe('R');
    expect(shortcutIn('maya', { id: 'tool:scale', base: 'R' }, none)).toBe('R');
    expect(shortcutIn('painter', { id: 'tool:scale', base: 'R' }, none)).toBe('');
    expect(shortcutIn('maya', { id: 'action:view.frameAll', base: 'Shift+A' }, none)).toBe('A');
    expect(shortcutIn('maya', { id: 'tool:edit', base: 'A' }, none)).toBe('T');
    expect(shortcutIn('maya', { id: 'tool:edit', base: 'A' }, { painter: {}, maya: { 'tool:edit': 'G' } })).toBe('G');
  });

  it('detects conflicts only between commands active in the same workspace', () => {
    const list = [cmd('a', 'K'), cmd('b', 'K', ['draw']), cmd('c', 'J', ['animate']), cmd('d', 'J', ['draw'])];
    const p = findConflicts('painter', list, none);
    expect(p.get('a')).toEqual(['b']);
    expect(p.has('c')).toBe(false);
    expect(findConflicts('maya', list, none).size).toBe(0);
  });
});
