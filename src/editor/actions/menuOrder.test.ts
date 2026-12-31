import { describe, expect, it } from 'vitest';
import { actions, MENU_GROUPS, MENU_ORDER, menuOrder, menuRank } from './index';

const menuNames = () => [...new Set(actions.all().filter((a) => a.menu).map((a) => a.menu!))];
const itemsOf = (menu: string) => menuOrder(menu, actions.all().filter((a) => a.menu === menu));

describe('menu order', () => {
  it('keeps the items of a group together, whatever order numbers the files chose', () => {
    const items = [
      { id: 'frames.a', group: 'flip', order: 1 },
      { id: 'tween.a', group: 'tween', order: 1 },
      { id: 'frames.b', group: 'flip', order: 2 },
      { id: 'tween.b', group: 'tween', order: 2 },
      { id: 'plain' },
    ];
    expect(menuOrder('Some menu', items).map((a) => a.id)).toEqual(['frames.a', 'frames.b', 'tween.a', 'tween.b', 'plain']);
  });

  it('every shipped menu shows each group once, as one block', () => {
    for (const menu of menuNames()) {
      const groups = itemsOf(menu).map((a) => a.group ?? '');
      const blocks = groups.filter((g, i) => i === 0 || g !== groups[i - 1]);
      expect(blocks, menu).toEqual([...new Set(blocks)]);
    }
  });

  it('inside a group the items keep their order numbers', () => {
    for (const menu of menuNames()) {
      const items = itemsOf(menu);
      for (let i = 1; i < items.length; i++) {
        if ((items[i].group ?? '') === (items[i - 1].group ?? '')) expect(items[i].order ?? 100, `${menu}: ${items[i].id}`).toBeGreaterThanOrEqual(items[i - 1].order ?? 100);
      }
    }
  });

  it('listed groups come first, in the listed order', () => {
    const animate = itemsOf('Animate').map((a) => a.group ?? '');
    expect([...new Set(animate)]).toEqual(MENU_GROUPS.Animate);
    expect(itemsOf('Animate')[0].id).toBe('frames.prevFrame');
    const forces = [...new Set(itemsOf('Forces').map((a) => a.group ?? ''))];
    expect(forces).toEqual(MENU_GROUPS.Forces);
  });

  it('every group named in MENU_GROUPS exists', () => {
    for (const [menu, groups] of Object.entries(MENU_GROUPS)) {
      const have = new Set(itemsOf(menu).map((a) => a.group ?? ''));
      for (const g of groups) expect(have.has(g), `${menu}: ${g}`).toBe(true);
    }
  });

  it('the menu bar lists every shipped menu and ends with Help', () => {
    for (const menu of menuNames()) expect(MENU_ORDER, menu).toContain(menu);
    expect(MENU_ORDER[MENU_ORDER.length - 1]).toBe('Help');
    expect(menuRank('A new menu')).toBeLessThan(menuRank('Help'));
    expect(menuRank('A new menu')).toBeGreaterThan(menuRank('Render'));
  });
});
