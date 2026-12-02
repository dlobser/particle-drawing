/** Dev server only: serve the Forge node harness at /forge-harness.html (docs/FORGE_LINK.md). */
import type { Plugin } from 'vite';

export function forgeHarness(): Plugin {
  return {
    name: 'forge-harness',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/forge-harness\.html(\?|$)/.test(req.url)) req.url = req.url.replace('/forge-harness.html', '/src/forge-node/harness/index.html');
        next();
      });
    },
  };
}
