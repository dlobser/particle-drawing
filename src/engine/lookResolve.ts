/**
 * Look resolution of an evaluated stroke (pure): the stroke's own `look`, then its group node's
 * `look` (up the parents), then `layer.look`, then `settings.defaultLook`; per-stroke
 * `lookOverrides = { 'styles.0.density': 2 }` are applied to a copy. Smear strokes have no fallback
 * (they deposit ink only with a Look of their own). Used by the renderer (engine.ts) and by stroke
 * sound (engine/sound), so both read the same Look for a stroke.
 */
import type { Id, Look, PDDocument } from '../core/types';
import type { EvaluatedScene, EvaluatedStroke } from './evaluate';
import { isSoundStyle } from '../core/sound/model';

export function resolveStrokeLook(doc: PDDocument, scene: EvaluatedScene, es: EvaluatedStroke): Look | undefined {
  const s = es.stroke;
  let look = s.look ? scene.looks.get(s.look) : undefined;
  if (!look && s.kind === 'smear') return undefined;
  if (!look) {
    let g = s.group as Id | undefined;
    for (let guard = 0; g && guard < 64 && !look; guard++) {
      const node = scene.nodes.get(g);
      const lid = node?.look as Id | undefined;
      if (lid) look = scene.looks.get(lid);
      g = (node?.parent ?? undefined) as Id | undefined;
    }
  }
  if (!look) {
    const lid = es.layer.look as Id | undefined;
    if (lid) look = scene.looks.get(lid);
  }
  look ??= scene.looks.get(doc.settings.defaultLook);
  const ov = s.lookOverrides as Record<string, unknown> | undefined;
  if (look && ov && Object.keys(ov).length) {
    const copy: Look = { ...look, styles: look.styles.map((st) => ({ ...st })) };
    for (const [path, v] of Object.entries(ov)) {
      const m = /^styles\.(\d+)\.(.+)$/.exec(path);
      if (!m || !copy.styles[+m[1]]) continue;
      setPath(copy.styles[+m[1]] as Record<string, unknown>, m[2], v);
    }
    return copy;
  }
  return look;
}

/** Set a dotted path on a plain object (copies the objects along the way). */
function setPath(obj: Record<string, unknown>, path: string, v: unknown) {
  const parts = path.split('.');
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = cur[parts[i]];
    cur[parts[i]] = next && typeof next === 'object' ? { ...(next as Record<string, unknown>) } : {};
    cur = cur[parts[i]] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = v;
}

/**
 * The part of a Look the drawn picture depends on, as JSON (the image cache's Look hash, engine.ts):
 * sound styles are heard, not drawn, so each is replaced by a fixed placeholder (indices of the other
 * styles stay put) and editing a sound parameter does not re-render the Look's cached images.
 */
export function lookRenderJson(look: Look): string {
  const styles = look.styles;
  let sound = false;
  for (const st of styles) if (isSoundStyle(st)) sound = true;
  if (!sound) return JSON.stringify(look);
  return JSON.stringify({ ...look, styles: styles.map((st) => (isSoundStyle(st) ? SOUND_PLACEHOLDER : st)) });
}

const SOUND_PLACEHOLDER = { type: 'sound' };
