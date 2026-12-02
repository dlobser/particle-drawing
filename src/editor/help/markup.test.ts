import { describe, expect, it } from 'vitest';
import { bundleHelp } from './bundle';
import { anchorsOf, checkRef, findRefs, normKey, renderRefs, resolveLink, type RefIndex } from './markup';
import { renderMarkdown } from './render';

const inv: RefIndex = {
  workspaces: [{ id: 'draw', label: 'Draw' }],
  menus: [{ name: 'File', items: [{ id: 'file.saveAs', label: 'Save As… (.pdraw package)', keys: { painter: 'Ctrl+Shift+S', maya: 'Ctrl+Shift+S' } }] }],
  shortcutOnly: [],
  tools: [{ id: 'view.rotate', label: 'Rotate view', keys: { painter: 'R', maya: '' } }],
  panels: [{ id: 'smear', title: 'Smear', strings: ['Wet radius'], controls: [] }],
  properties: [{ owner: 'stroke', label: 'Width' }],
  uiStrings: ['Cache'],
};

describe('help markup', () => {
  it('finds references outside code only', () => {
    const refs = findRefs('a [[menu:File > Save As...]] `[[menu:Nope]]`\n```\n[[tool:X]]\n```\n[[key:R@painter]]');
    expect(refs.map((r) => r.raw)).toEqual(['[[menu:File > Save As...]]', '[[key:R@painter]]']);
  });

  it('validates against the inventory', () => {
    expect(checkRef({ kind: 'menu', body: 'File > Save As...' }, inv)).toBeNull();
    expect(checkRef({ kind: 'menu', body: 'File > Open' }, inv)).toMatch(/no item/);
    expect(checkRef({ kind: 'key', body: 'R@painter' }, inv)).toBeNull();
    expect(checkRef({ kind: 'key', body: 'R@maya' }, inv)).toMatch(/not bound/);
    expect(checkRef({ kind: 'panel', body: 'Smear > Wet radius' }, inv)).toBeNull();
    expect(checkRef({ kind: 'panel', body: 'Smear > Width' }, inv)).toBeNull();
    expect(checkRef({ kind: 'panel', body: 'Smear > Dry radius' }, inv)).toMatch(/no control/);
    expect(checkRef({ kind: 'tool', body: 'Rotate view' }, inv)).toBeNull();
    expect(checkRef({ kind: 'ui', body: 'Cache' }, inv)).toBeNull();
    expect(checkRef({ kind: 'ws', body: 'Paint' }, inv)).toMatch(/no workspace/);
    expect(normKey('Alt+BracketRight')).toBe('Alt+]');
  });

  it('renders references as plain Markdown', () => {
    expect(renderRefs('Use [[menu:File > Save]] or [[key:Ctrl+S]] in [[panel:Brush]]. `[[ui:x]]`')).toBe('Use **File > Save** or `Ctrl+S` in **Brush**. `[[ui:x]]`');
  });

  it('resolves links and anchors', () => {
    expect(resolveLink('tutorials/a.md', '../reference/panels.md#panel-brush')).toEqual({ path: 'reference/panels.md', anchor: 'panel-brush' });
    expect(resolveLink('tutorials/a.md', 'b.md')).toEqual({ path: 'tutorials/b.md', anchor: '' });
    expect(anchorsOf('# Hello world\n## Why it works / what to know\n## Steps\n## Steps\n<a id="x"></a>')).toEqual(['hello-world', 'why-it-works--what-to-know', 'steps', 'steps-1', 'x']);
  });

  it('renders Markdown to escaped HTML', () => {
    const html = renderMarkdown('# T\n1. Click [[menu:File > Save]] <b>\n   *You should see:* x\n2. Two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n> - **s** — c');
    expect(html).toContain('<h1 id="t">T</h1>');
    expect(html).toContain('&lt;b&gt;');
    expect(html).toContain('pd-help-ref-menu');
    expect(html).toContain('<table>');
    expect(html).toContain('<blockquote>');
    expect(html.match(/<ol>/g)?.length).toBe(1);
  });

  it('bundles pages into one file with in-file links', () => {
    const { md, txt, llms } = bundleHelp(
      { 'index.md': '# Home\nSee [the fluid page](tutorials/fluid.md#steps).', 'tutorials/fluid.md': '# Fluid\nFlow.\n## Steps\n1. [[menu:Forces > Run fluid sim]]' },
      { version: '1', commit: 'abc', date: '2026-01-01' },
    );
    expect(md).toContain('commit abc');
    expect(md).toContain('[the fluid page](#page-tutorials-fluid--steps)');
    expect(md).toContain('<a id="page-tutorials-fluid--steps"></a>');
    expect(md).toContain('**Forces > Run fluid sim**');
    expect(md).toContain('*Source: docs/help/tutorials/fluid.md*');
    expect(txt).not.toContain('**');
    expect(llms).toContain('[Fluid](../tutorials/fluid.md)');
  });
});
