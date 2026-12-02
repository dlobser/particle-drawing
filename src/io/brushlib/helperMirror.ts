/**
 * The local helper (`npm run helper`) as a library location: `<root>/brushes/*.pdbrush`, no permission prompts.
 * Routes (server/helper.mjs): GET /api/brushes, GET|PUT|DELETE /api/brush?name=<file>.
 */
import { helperUrl } from '../render/helperClient';
import type { Mirror, MirrorFile } from './library';

async function ok(r: Response): Promise<Response> {
  if (r.ok) return r;
  let msg = `${r.status} ${r.statusText}`;
  try {
    const j = (await r.json()) as { error?: string };
    if (j.error) msg = j.error;
  } catch {
    /* keep status text */
  }
  throw new Error(`Helper: ${msg}`);
}

export class HelperMirror implements Mirror {
  readonly kind = 'helper' as const;
  constructor(readonly root: string, readonly base = helperUrl()) {}

  get label() {
    return `${this.root.replace(/[\\/]+$/, '')}/brushes (helper)`;
  }

  async list(): Promise<MirrorFile[]> {
    const j = (await (await ok(await fetch(`${this.base}/api/brushes`))).json()) as { files: string[] };
    return (j.files ?? []).map((name) => ({ name, read: async () => (await ok(await fetch(`${this.base}/api/brush?name=${encodeURIComponent(name)}`))).text() }));
  }

  async write(name: string, text: string) {
    await ok(await fetch(`${this.base}/api/brush?name=${encodeURIComponent(name)}`, { method: 'PUT', body: text, headers: { 'Content-Type': 'application/json' } }));
  }

  async remove(name: string) {
    const r = await fetch(`${this.base}/api/brush?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (r.status !== 404) await ok(r);
  }
}
