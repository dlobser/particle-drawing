// Builds the help: inventory -> generated reference pages -> one-file export for an AI assistant.
//   docs/help/reference/_inventory.json             real menus / tools / keys / panels / properties
//   docs/help/reference/{menus,tools,shortcuts,panels,properties}.md   generated reference
//   docs/help/dist/particle-drawing-help.md (+ .txt) and docs/help/dist/llms.txt
// Usage: npm run help:build
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadInventory, writeInventory } from './help-inventory.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const help = join(root, 'docs', 'help');

const { inventory, mods } = await loadInventory(['/src/editor/help/referenceGen.ts', '/src/editor/help/bundle.ts', '/src/editor/help/toc.ts']);
writeInventory(inventory);

const gen = mods['/src/editor/help/referenceGen.ts'];
const notes = readFileSync(join(help, 'reference', '_notes.md'), 'utf8');
for (const [path, md] of Object.entries(gen.referencePages(inventory, notes))) writeFileSync(join(help, path), md.trimEnd() + '\n');

const { HELP_PAGES, HELP_BUNDLE_NAME } = mods['/src/editor/help/toc.ts'];
const pages = {};
const missing = [];
for (const p of HELP_PAGES) {
  const f = join(help, p);
  if (existsSync(f)) pages[p] = readFileSync(f, 'utf8');
  else missing.push(p);
}
let commit = 'unknown';
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
} catch {
  /* not a git checkout */
}
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const date = new Date().toISOString().slice(0, 10);
const { md, txt, llms } = mods['/src/editor/help/bundle.ts'].bundleHelp(pages, { version, commit, date });
const dist = join(help, 'dist');
mkdirSync(dist, { recursive: true });
writeFileSync(join(dist, HELP_BUNDLE_NAME), md);
writeFileSync(join(dist, HELP_BUNDLE_NAME.replace(/\.md$/, '.txt')), txt);
writeFileSync(join(dist, 'llms.txt'), llms);
const kb = (s) => `${(Buffer.byteLength(s) / 1024).toFixed(0)} KB`;
console.log(`help: ${Object.keys(pages).length} pages${missing.length ? ` (missing: ${missing.join(', ')})` : ''}`);
console.log(`help: ${HELP_BUNDLE_NAME} ${kb(md)} (~${Math.round(md.length / 4 / 1000)}k tokens), .txt ${kb(txt)}, llms.txt ${kb(llms)} -> ${dist}`);
