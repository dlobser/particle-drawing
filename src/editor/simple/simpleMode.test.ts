/** Simple mode in the editor: flagged registrations hide, unflagged ones stay, the switch is one undo step. */
import { describe, expect, it } from 'vitest';
import { actions } from '../actions';
import { panels } from '../panels';
import { tools } from '../tools';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { allProperties } from '../../core/properties';
import { shownNow, simpleModeOn, toggleSimpleMode } from './simpleMode';

const menus = (simple: boolean) => new Set(actions.all().filter((a) => a.menu && shownNow(a, simple)).map((a) => a.menu!));
const panelIds = (simple: boolean) => panels.all().filter((p) => shownNow(p, simple)).map((p) => p.id);
const toolIds = (simple: boolean) => tools.all().filter((t) => shownNow(t, simple)).map((t) => t.id);

describe('simple mode: registries', () => {
  it('the Forces menu disappears; File, Edit, View, Stroke, Animate, Render stay', () => {
    expect(menus(false).has('Forces')).toBe(true);
    expect(menus(true).has('Forces')).toBe(false);
    for (const m of ['File', 'Edit', 'View', 'Stroke', 'Animate', 'Render', 'Help']) expect(menus(true).has(m), m).toBe(true);
  });

  it('dynamic panels hide; animation panels stay', () => {
    for (const id of ['forces', 'fluid', 'drivers', 'echo', 'effects', 'smear', 'trails', 'tween', 'depth']) {
      expect(panelIds(false), id).toContain(id);
      expect(panelIds(true), id).not.toContain(id);
    }
    for (const id of ['timeline', 'look', 'inspector', 'brush', 'transform', 'cameras', 'outliner']) expect(panelIds(true), id).toContain(id);
  });

  it('dynamic tools hide; drawing tools stay', () => {
    for (const id of ['force', 'fieldPaint', 'smear', 'tweenPairs']) expect(toolIds(true), id).not.toContain(id);
    for (const id of ['brush', 'eraser', 'select', 'edit']) expect(toolIds(true), id).toContain(id);
  });

  it('dynamic actions hide (and so their shortcuts); shape keys, morphs and keys stay', () => {
    const hidden = (id: string) => !shownNow(actions.require(id), true);
    for (const id of ['tween.toggle', 'animateOn.open', 'depth.toggle', 'fluid.run', 'echo.add', 'smear.tool', 'forces.add.noise']) expect(hidden(id), id).toBe(true);
    for (const id of ['tween.cycleKey', 'tween.morphTo', 'view.simpleMode', 'view.play']) expect(hidden(id), id).toBe(false);
  });

  it('dynamic properties are flagged (draw-on, echo, forces, depth, accumulation); plain ones are not', () => {
    const flag = (owner: string, path: string) => allProperties().find((d) => d.owner === owner && d.path === path)?.dynamic;
    expect(flag('stroke', 'reveal.head')).toBe('drawon');
    expect(flag('settings', 'depth.enabled')).toBe('depth');
    expect(flag('settings', 'accumulation.passes')).toBe('accumulation');
    expect(flag('look', 'bleed.amount')).toBe('smear');
    expect(flag('stroke', 'wet.amount')).toBeUndefined();
    expect(flag('settings', 'fps')).toBeUndefined();
    expect(flag('settings', 'simpleMode')).toBeUndefined();
  });
});

describe('simple mode: switch', () => {
  it('View > Simple mode toggles with a check mark, one undo step, and leaves a hidden tool for the brush', () => {
    const a = actions.require('view.simpleMode');
    expect(a.menu).toBe('View');
    expect(a.shortcut).toBe('Alt+M');
    useEditor.getState().setTool('force');
    const ctx = { store: docStore, engine: null, workspace: useEditor.getState().workspace };
    expect(a.checked!(ctx)).toBe(false);
    void a.run(ctx);
    expect(simpleModeOn()).toBe(true);
    expect(a.checked!(ctx)).toBe(true);
    expect(useEditor.getState().toolId).toBe('brush');
    docStore.undo();
    expect(simpleModeOn()).toBe(false);
    docStore.redo();
    expect(simpleModeOn()).toBe(true);
    toggleSimpleMode(false);
    expect(simpleModeOn()).toBe(false);
  });
});
