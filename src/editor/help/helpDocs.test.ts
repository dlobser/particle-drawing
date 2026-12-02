/**
 * The help docs must describe the app as it is: every [[menu:…]] / [[key:…]] / [[tool:…]] /
 * [[panel:…]] / [[prop:…]] / [[ui:…]] / [[ws:…]] reference in docs/help/**.md must exist in the live
 * registries / editor source, and every relative link must point at an existing page and heading.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildInventory } from './inventory.node';
import { anchorsOf, checkRef, findRefs, linksOf, resolveLink } from './markup';

const root = process.cwd();
const helpDir = join(root, 'docs', 'help');

function mdFiles(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) {
      if (n !== 'dist') mdFiles(p, out);
    } else if (n.endsWith('.md')) out.push(p);
  }
  return out;
}

const lineOf = (src: string, index: number) => src.slice(0, index).split('\n').length;

describe('help docs', () => {
  const inv = buildInventory(root);
  const files = mdFiles(helpDir);
  const pages = new Map(files.map((f) => [relative(helpDir, f).replace(/\\/g, '/'), readFileSync(f, 'utf8')]));

  it('has pages', () => {
    expect(pages.size).toBeGreaterThan(5);
  });

  it('every menu item, tool, key, panel, control, property and UI text they name exists in the app', () => {
    const errors: string[] = [];
    for (const [path, src] of pages) {
      for (const r of findRefs(src)) {
        const e = checkRef(r, inv);
        if (e) errors.push(`${path}:${lineOf(src, r.index)} ${r.raw}: ${e}`);
      }
    }
    expect(errors).toEqual([]);
  });

  it('every link between pages resolves to a page and heading', () => {
    const anchors = new Map([...pages].map(([p, s]) => [p, new Set(anchorsOf(s))]));
    const errors: string[] = [];
    for (const [path, src] of pages) {
      for (const l of linksOf(src)) {
        const { path: target, anchor } = resolveLink(path, l.href);
        if (!anchors.has(target)) errors.push(`${path}:${lineOf(src, l.index)} link to missing page ${l.href}`);
        else if (anchor && !anchors.get(target)!.has(anchor)) errors.push(`${path}:${lineOf(src, l.index)} link to missing heading ${l.href}`);
      }
    }
    expect(errors).toEqual([]);
  });
});
