/**
 * What a brand-new project starts with: a black background and the owner's brushes (Oil, Chalk,
 * Airbrush, Sumi) already in the project as Looks, the first one being the Look for new strokes.
 * The Looks are added through the library's own matching (planLook), so picking one of those
 * brushes later reuses the Look instead of adding a copy.
 */
import { createBrush, createDocument } from '../../core';
import type { Brush, PDDocument, RGBA } from '../../core';
import { planLook } from './project';
import { ownerStarters } from './starters';

export const START_BACKGROUND: RGBA = [0, 0, 0, 1];
export const START_INK: RGBA = [1, 1, 1, 1];

export function createStartDocument(): PDDocument {
  const doc = createDocument({ exposure: 1 });
  doc.settings.background = [...START_BACKGROUND] as RGBA;
  let first: string | undefined;
  for (const p of ownerStarters()) {
    const plan = planLook(doc, p);
    if (!plan) continue;
    let id: string;
    if (plan.kind === 'add') {
      plan.look.name = p.name;
      doc.curves.push(...plan.curves);
      doc.assets = [...(doc.assets ?? []), ...plan.assets];
      // owner brushes first, so they lead the Look list
      doc.looks.splice(doc.looks.filter((l) => l.libraryPreset).length, 0, plan.look);
      id = plan.look.id;
    } else id = plan.lookId;
    first ??= id;
  }
  if (first) doc.settings.defaultLook = first;
  return doc;
}

/** The brush a first-time user starts with: the first owner brush's settings, white ink. */
export function defaultEditorBrush(): Brush {
  const p = ownerStarters()[0];
  return { ...createBrush(), ...((p?.data ?? {}) as Partial<Brush>), name: p?.name ?? 'Default', color: [...START_INK] as RGBA };
}
