/**
 * Editor-side export / import commands: SVG at the current frame, SVG paths onto the active surface,
 * baked polylines, USD, preset files (brush, Look, fields, rig), and project save helpers that add a
 * preview thumbnail.
 */
import { addItem, addStroke, mutate, newId, newSeed, type Look, type PDDocument, type SceneNode } from '../../core';
import { safeFilePart } from '../../io/naming';
import { bakedPolylines, exportFrames, polylinesToCsv, polylinesToJson } from '../../io/polyline';
import { instantiatePreset, parsePreset, presetToJson, PRESET_EXTENSION, type PresetKind } from '../../io/presets';
import { projectBaseName, saveProject, type SaveOptions } from '../../io/projectFiles';
import { renderPreviewPng } from '../../io/render/runner';
import { downloadBlob } from '../../io/render/sinks';
import { documentToSvg, svgToStrokes } from '../../io/svg';
import { documentToUsda } from '../../io/usd';
import { ensureDrawingForStroke } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { activeLayerId, activeLook, activeSurfaceId, docStore, getEngine, requestRender } from '../state/session';

const base = () => safeFilePart(projectBaseName(docStore.doc));
const say = (message: string) => useEditor.setState({ message });

export function pickTextFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

export function exportSvgAtFrame(frame = useEditor.getState().frame, background = true) {
  downloadBlob(new Blob([documentToSvg(docStore.doc, { frame, background })], { type: 'image/svg+xml' }), `${base()}.${String(frame).padStart(5, '0')}.svg`);
  say(`Exported SVG of frame ${frame}`);
}

export function exportPolylines(allFrames: boolean, csv: boolean) {
  const doc = docStore.doc;
  const frames = bakedPolylines(doc, exportFrames(doc, allFrames, useEditor.getState().frame));
  const text = csv ? polylinesToCsv(frames) : polylinesToJson(doc, frames);
  downloadBlob(new Blob([text], { type: csv ? 'text/csv' : 'application/json' }), `${base()}${allFrames ? '' : `.${useEditor.getState().frame}`}.polylines.${csv ? 'csv' : 'json'}`);
}

export function exportUsd() {
  downloadBlob(new Blob([documentToUsda(docStore.doc)], { type: 'text/plain' }), `${base()}.usda`);
}

/** Import SVG paths as strokes on the active surface, into the active layer at the current frame. */
export async function importSvgPaths() {
  const file = await pickTextFile('.svg,image/svg+xml');
  if (!file) return;
  const surface = activeSurfaceId();
  const layerId = activeLayerId();
  if (!surface || !layerId) throw new Error('No surface or layer to import onto');
  const look = activeLook()?.id ?? docStore.doc.settings.defaultLook;
  const strokes = svgToStrokes(await file.text(), { surface, look, defaultWidth: useEditor.getState().brush.width as number | undefined, seed: newSeed });
  if (!strokes.length) throw new Error(`No paths found in ${file.name}`);
  const frame = useEditor.getState().frame;
  docStore.beginGesture(`Import ${file.name}`);
  try {
    const drawing = ensureDrawingForStroke(layerId, frame);
    if (!drawing) throw new Error('The active layer is locked');
    for (const s of strokes) docStore.execute(addStroke(s, layerId, drawing.id, 'Import SVG path'));
  } finally {
    docStore.endGesture();
  }
  say(`Imported ${strokes.length} path(s) from ${file.name}`);
}

// ---------------------------------------------------------------------------------------------
// presets

function descendants(doc: PDDocument, ids: Set<string>): SceneNode[] {
  const out = doc.nodes.filter((n) => ids.has(n.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of doc.nodes) {
      if (!out.includes(n) && n.parent && out.some((o) => o.id === n.parent)) {
        out.push(n);
        grew = true;
      }
    }
  }
  return out;
}

export function exportPreset(kind: PresetKind) {
  const doc = docStore.doc;
  let data: unknown;
  let name: string;
  if (kind === 'look') {
    const look = activeLook();
    if (!look) throw new Error('No active Look');
    data = look;
    name = look.name;
  } else if (kind === 'brush') {
    const brush = useEditor.getState().brush as unknown as Record<string, unknown>;
    data = { ...brush, name: brush.name ?? 'Brush' };
    name = 'brush';
  } else if (kind === 'field') {
    if (!doc.fields.length) throw new Error('The project has no fields');
    data = { name: 'Fields', fields: doc.fields };
    name = 'fields';
  } else {
    const sel = new Set(useEditor.getState().selection);
    const nodes = descendants(doc, sel);
    if (!nodes.length) throw new Error('Select the rig nodes (cameras, groups, surfaces) to export');
    data = { name: nodes[0].name, nodes };
    name = nodes[0].name;
  }
  downloadBlob(new Blob([presetToJson(kind, data, doc)], { type: 'application/json' }), `${safeFilePart(name)}${PRESET_EXTENSION}`);
  say(`Exported ${kind} preset`);
}

export async function importPreset() {
  const file = await pickTextFile(`${PRESET_EXTENSION},.json`);
  if (!file) return;
  const p = parsePreset(await file.text());
  const inst = instantiatePreset(p);
  if (p.kind === 'brush') {
    const { name: _n, ...brush } = inst.data;
    useEditor.getState().setBrush(brush as never);
    say(`Brush preset "${p.name}" loaded`);
    return;
  }
  docStore.beginGesture(`Import ${p.kind} preset`);
  try {
    for (const c of inst.curves) docStore.execute(addItem('curves', c));
    for (const a of inst.assets) docStore.execute(addItem('assets', a));
    if (p.kind === 'look') {
      docStore.execute(addItem('looks', inst.data as unknown as Look));
      useEditor.setState({ activeLookId: inst.data.id as string });
    } else if (p.kind === 'field') {
      const fields = (Array.isArray(inst.data.fields) ? inst.data.fields : [inst.data]) as Record<string, unknown>[];
      for (const f of fields) if (typeof f.id === 'string') f.id = newId('fld');
      docStore.execute(
        mutate('Import fields', { ids: [], structural: true }, (d) => d.fields.push(...fields), (d) => {
          for (const f of fields) d.fields.splice(d.fields.indexOf(f), 1);
        }),
      );
    } else {
      // rig: new node ids, parents and references rewritten
      const nodes = (inst.data.nodes as SceneNode[]) ?? [];
      const map = new Map(nodes.map((n) => [n.id, newId('n')]));
      const remap = (v: unknown): unknown =>
        typeof v === 'string' ? map.get(v) ?? v : Array.isArray(v) ? v.map(remap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x)])) : v;
      for (const n of nodes) {
        const copy = remap(n) as SceneNode;
        if (copy.parent && !map.has(n.parent ?? '')) copy.parent = null;
        docStore.execute(addItem('nodes', copy));
      }
    }
  } finally {
    docStore.endGesture();
  }
  requestRender();
  say(`Imported ${p.kind} preset "${p.name}"`);
}

// ---------------------------------------------------------------------------------------------
// project save with a preview thumbnail

export async function saveWithPreview(mode: SaveOptions['mode']): Promise<string | null> {
  let preview: Uint8Array | undefined;
  const engine = getEngine();
  if (engine) {
    try {
      preview = await renderPreviewPng(engine, docStore.doc, useEditor.getState().frame, 384);
    } catch (e) {
      console.warn('[save] preview failed', e);
    } finally {
      requestRender();
    }
  }
  const where = await saveProject(docStore.doc, { mode, preview, defaultName: `${base()}.pdraw` });
  if (where) say(`Saved ${where}`);
  return where;
}
