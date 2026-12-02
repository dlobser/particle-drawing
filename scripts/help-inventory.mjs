// Dumps the real inventory of menus / actions / shortcuts / tools / panels / properties to
// docs/help/reference/_inventory.json, by loading the app's registries through Vite's SSR loader.
// Usage: node scripts/help-inventory.mjs   (npm run help:inventory)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Load the inventory (and optional extra modules) through Vite; returns { inventory, mods }. */
export async function loadInventory(extra = []) {
  const server = await createServer({
    root,
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const inv = await server.ssrLoadModule('/src/editor/help/inventory.node.ts');
    const mods = {};
    for (const m of extra) mods[m] = await server.ssrLoadModule(m);
    return { inventory: inv.buildInventory(root), mods };
  } finally {
    await server.close();
  }
}

export function writeInventory(inventory) {
  const out = join(root, 'docs', 'help', 'reference', '_inventory.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(inventory, null, 1) + '\n');
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { inventory } = await loadInventory();
  const out = writeInventory(inventory);
  const n = inventory.menus.reduce((s, m) => s + m.items.length, 0);
  console.log(`help inventory: ${inventory.menus.length} menus / ${n} items, ${inventory.shortcutOnly.length} shortcut-only actions, ${inventory.tools.length} tools, ${inventory.panels.length} panels, ${inventory.properties.length} properties -> ${out}`);
}
