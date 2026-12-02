/**
 * Library build for Forge (`npm run build:forge`):
 *   dist/forge/particle-drawing-engine.js   the headless engine, one self-contained ES module
 *   dist/forge/particle_drawing.node.js     the Forge node (plain ES module, copied as written)
 * See docs/FORGE_LINK.md.
 */
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const NODE_FILE = 'src/forge-node/particle_drawing.node.js';

export default defineConfig({
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist/forge',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    minify: true,
    copyPublicDir: false,
    lib: {
      entry: 'src/forge-node/engine.entry.ts',
      formats: ['es'],
      fileName: () => 'particle-drawing-engine.js',
    },
    rollupOptions: { output: { codeSplitting: false } as Record<string, unknown> },
  },
  plugins: [
    {
      // One file: module workers (e.g. the mesh BVH builder) would be separate files. Every engine
      // worker has a same-thread fallback for when `new Worker` throws, so the bundle uses that.
      name: 'forge-no-workers',
      enforce: 'pre',
      transform(code, id) {
        if (!/\.[cm]?[jt]s$/.test(id) || !code.includes('new Worker(')) return null;
        const out = code.replace(/new Worker\(\s*new URL\([^)]*\)[^)]*\)/g, "(() => { throw new Error('workers are not bundled for Forge'); })()");
        return out === code ? null : { code: out, map: null };
      },
    },
    {
      name: 'forge-node-file',
      buildStart() {
        this.addWatchFile(NODE_FILE);
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'particle_drawing.node.js', source: readFileSync(NODE_FILE, 'utf8') });
      },
    },
  ],
});
