/**
 * Look assignment and management as undoable commands (Look panel, Stroke > Assign Look):
 * assign a Look to many strokes in one step, new / duplicate / delete Looks (delete reassigns users
 * to the project default), and "make unique" (selected strokes get their own copy of their Look).
 */
import { addItem, clone, CompositeCommand, createStyle, mutate, newId, removeItems, setProperty, type Command, type Id, type Look, type LookStyle, type PDDocument, type Stroke } from '../../core';

export function strokesOf(doc: PDDocument, ids: Id[]): Stroke[] {
  const set = new Set(ids);
  return doc.strokes.filter((s) => set.has(s.id));
}

/** How many strokes use a Look (by their own `look`). */
export function lookUsage(doc: PDDocument, lookId: Id): number {
  let n = 0;
  for (const s of doc.strokes) if (s.look === lookId) n++;
  return n;
}

/** The Look shared by these strokes, or 'mixed' / undefined (no strokes). */
export function commonLook(strokes: Stroke[]): Id | 'mixed' | undefined {
  if (!strokes.length) return undefined;
  const first = strokes[0].look;
  return strokes.every((s) => s.look === first) ? first : 'mixed';
}

/** One undo step: every given stroke gets `lookId` (strokes already using it are left alone). */
export function assignLookCommand(doc: PDDocument, strokeIds: Id[], lookId: Id): Command | null {
  const kids = strokesOf(doc, strokeIds).filter((s) => s.look !== lookId).map((s) => setProperty(s.id, 'look', lookId));
  if (!kids.length) return null;
  const name = doc.looks.find((l) => l.id === lookId)?.name ?? 'Look';
  return new CompositeCommand(`Assign Look "${name}" to ${kids.length} stroke${kids.length === 1 ? '' : 's'}`, kids);
}

/** A fresh Look with default settings (particle style; cross-sections from the project default Look). */
export function newDefaultLook(doc: PDDocument, name?: string): Look {
  const base = doc.looks.find((l) => l.id === doc.settings.defaultLook) ?? doc.looks[0];
  const ps = base?.styles.find((s) => s.type === 'particles') ?? doc.looks.flatMap((l) => l.styles).find((s) => s.type === 'particles');
  const fields: Record<string, unknown> = {};
  if (ps?.profileA) fields.profileA = ps.profileA;
  if (ps?.profileB) fields.profileB = ps.profileB;
  return { id: newId('lk'), name: name ?? uniqueName(doc, 'Look'), styles: [createStyle('particles', fields)] };
}

export function duplicateOf(doc: PDDocument, look: Look): Look {
  return { ...clone(look), id: newId('lk'), name: uniqueName(doc, `${look.name} copy`) };
}

export function uniqueName(doc: PDDocument, base: string): string {
  const names = new Set(doc.looks.map((l) => l.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Add a Look and (optionally) assign it to strokes, as one undo step. */
export function addLookCommand(doc: PDDocument, look: Look, label: string, assignTo: Id[] = []): Command {
  const kids: Command[] = [addItem('looks', look, undefined, label)];
  for (const s of strokesOf(doc, assignTo)) if (s.look !== look.id) kids.push(setProperty(s.id, 'look', look.id));
  return new CompositeCommand(label, kids);
}

/**
 * Give the strokes their own copy of their Look (one copy per Look they use), so edits stop affecting
 * other strokes. A Look already used only by these strokes is kept as it is.
 */
export function makeUniqueCommand(doc: PDDocument, strokeIds: Id[]): { command: Command | null; looks: Id[] } {
  const strokes = strokesOf(doc, strokeIds);
  const byLook = new Map<Id, Stroke[]>();
  for (const s of strokes) byLook.set(s.look, [...(byLook.get(s.look) ?? []), s]);
  const kids: Command[] = [];
  const looks: Id[] = [];
  for (const [lookId, users] of byLook) {
    const look = doc.looks.find((l) => l.id === lookId);
    if (!look) continue;
    if (lookUsage(doc, lookId) === users.length) {
      looks.push(lookId);
      continue;
    }
    const copy = duplicateOf(doc, look);
    copy.name = uniqueName(doc, `${look.name} (unique)`);
    kids.push(addItem('looks', copy));
    for (const s of users) kids.push(setProperty(s.id, 'look', copy.id));
    looks.push(copy.id);
  }
  return { command: kids.length ? new CompositeCommand('Make Look unique', kids) : null, looks };
}

/**
 * Delete a Look: its strokes move to the project default Look, layers / groups that named it fall
 * back to inheriting. The project default Look itself cannot be deleted (returns null).
 */
export function deleteLookCommand(doc: PDDocument, lookId: Id): Command | null {
  const fallback = doc.settings.defaultLook;
  if (lookId === fallback || doc.looks.length < 2) return null;
  const kids: Command[] = [];
  for (const s of doc.strokes) if (s.look === lookId) kids.push(setProperty(s.id, 'look', fallback));
  const owners = [...doc.layers, ...doc.nodes].filter((o) => (o as { look?: unknown }).look === lookId) as { id: Id; look?: Id }[];
  if (owners.length) {
    kids.push(
      mutate(
        'Clear Look references',
        { ids: owners.map((o) => o.id) },
        () => owners.forEach((o) => delete o.look),
        () => owners.forEach((o) => (o.look = lookId)),
      ),
    );
  }
  kids.push(removeItems([lookId], 'Delete Look'));
  const name = doc.looks.find((l) => l.id === lookId)?.name ?? 'Look';
  return new CompositeCommand(`Delete Look "${name}"`, kids);
}

// ---------- the style stack of one Look (Look panel) ----------

const lookIn = (doc: PDDocument, lookId: Id): Look => {
  const look = doc.looks.find((l) => l.id === lookId);
  if (!look) throw new Error(`No Look ${lookId}`);
  return look;
};

/** Append a style to a Look's stack (one undo step). */
export function addStyleCommand(lookId: Id, style: LookStyle, label = 'Add style'): Command {
  return mutate(label, { ids: [lookId] }, (doc) => void lookIn(doc, lookId).styles.push(style), (doc) => {
    const styles = lookIn(doc, lookId).styles;
    styles.splice(styles.indexOf(style), 1);
  });
}

/** Remove the style at `index` (undo puts the same object back in place). Null when there is none. */
export function removeStyleCommand(doc: PDDocument, lookId: Id, index: number, label = 'Remove style'): Command | null {
  const style = doc.looks.find((l) => l.id === lookId)?.styles[index];
  if (!style) return null;
  return mutate(label, { ids: [lookId] }, (d) => void lookIn(d, lookId).styles.splice(index, 1), (d) => void lookIn(d, lookId).styles.splice(index, 0, style));
}

/** Swap the style at `index` with its neighbour (`dir` -1 = up / drawn earlier, +1 = down). Null at the ends. */
export function moveStyleCommand(doc: PDDocument, lookId: Id, index: number, dir: -1 | 1): Command | null {
  const n = doc.looks.find((l) => l.id === lookId)?.styles.length ?? 0;
  const j = index + dir;
  if (index < 0 || index >= n || j < 0 || j >= n) return null;
  const swap = (d: PDDocument) => {
    const styles = lookIn(d, lookId).styles;
    [styles[index], styles[j]] = [styles[j], styles[index]];
  };
  return mutate('Reorder styles', { ids: [lookId] }, swap, swap);
}

/** A small swatch colour for a Look: its first style colour when it has one, else a hue from its id. */
export function lookSwatch(look: Look): string {
  for (const st of look.styles) {
    const c = (st as Record<string, unknown>).color ?? (st as Record<string, unknown>).tint;
    if (Array.isArray(c) && c.length >= 3 && c.every((v) => typeof v === 'number')) {
      const [r, g, b] = c.map((v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255));
      return `rgb(${r},${g},${b})`;
    }
  }
  let h = 0;
  for (const ch of look.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 45% 55%)`;
}
