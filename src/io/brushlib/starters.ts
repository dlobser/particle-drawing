/**
 * Starter brushes shipped with the app (read-only "Built-in" group; Duplicate makes an editable copy).
 * Textures are generated here (no downloaded assets). Ids and dates are fixed so they stay stable.
 */
import { createBrush, createCell, createStyle, hash01 } from '../../core';
import type { Asset, CurveAsset, Look, LookStyle } from '../../core/types';
import { PROFILE_PRESETS, RESPONSE_PRESETS, cloneCurve } from '../../curves/presets';
import { bytesToDataUrl } from '../package/pdraw';
import { encodePng } from '../render/png';
import { buildPreset, type BrushPreset } from './format';
import { OWNER_BRUSHES } from './ownerBrushes';

const DATE = new Date('2026-12-01T00:00:00Z');

const curve = (id: string, name: string, preset: keyof typeof PROFILE_PRESETS): CurveAsset => ({ id, name, ...cloneCurve(PROFILE_PRESETS[preset]) });

/**
 * Dry-brush alpha texture: bristle streaks across the width (rows), each with its own ink level and dry
 * gaps along the length. White RGB, the ink is in alpha. Deterministic.
 */
export function dryBrushTexture(w = 256, h = 64): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  const bristles = 22;
  for (let y = 0; y < h; y++) {
    const b = Math.floor((y / h) * bristles);
    const level = 0.45 + 0.55 * hash01(b, 7);
    const edge = Math.min(y, h - 1 - y) / (h * 0.12);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      // dry gaps: a few soft breaks per bristle along the tile, more towards the tail
      const g = Math.sin((u * (3 + 4 * hash01(b, 3)) + hash01(b, 5)) * Math.PI * 2);
      const gap = g > 0.55 + 0.4 * (1 - u) ? 0.15 : 1;
      const grain = 0.8 + 0.2 * hash01(x * 131 + y, 11);
      const a = Math.max(0, Math.min(1, level * gap * grain * Math.min(1, edge)));
      const o = (y * w + x) * 4;
      px[o] = px[o + 1] = px[o + 2] = 255;
      px[o + 3] = Math.round(a * 255);
    }
  }
  return encodePng(w, h, px);
}

interface StarterDef {
  key: string;
  name: string;
  tags: string[];
  brush: Partial<ReturnType<typeof createBrush>>;
  styles: (c: Record<string, string>) => LookStyle[];
  curves?: CurveAsset[];
  assets?: Asset[];
}

const pressureWidth = (min: number, max = 1) => createCell('pressure', 'width', { min, max, curve: cloneCurve(RESPONSE_PRESETS.easeOut) });
const speedScatter = (max: number) => createCell('speed', 'scatter', { min: 0, max, mode: 'add' });

function defs(): StarterDef[] {
  return [
    {
      key: 'pencil-dust', name: 'Pencil dust', tags: ['particles', 'pencil'],
      brush: { width: 6, dynamics: [pressureWidth(0.15), speedScatter(6)] },
      curves: [curve('crv_bi_even', 'Even', 'even'), curve('crv_bi_centre', 'Centre', 'centre')],
      styles: () => [createStyle('particles', { profileA: 'crv_bi_even', profileB: 'crv_bi_centre', density: 0.8, dotSize: 1.2 })],
    },
    {
      key: 'soft-charcoal', name: 'Soft charcoal', tags: ['particles', 'charcoal'],
      brush: { width: 16, dynamics: [pressureWidth(0.3), speedScatter(14), createCell('pressure', 'opacity', { min: 0.35, max: 1 })] },
      curves: [curve('crv_bi_softbell', 'Soft bell', 'softBell'), curve('crv_bi_centre2', 'Centre', 'centre')],
      styles: () => [createStyle('particles', {
        profileA: 'crv_bi_softbell', profileB: 'crv_bi_centre2', density: 1.1, dotSize: 2.2, sizeJitter: 0.6, opacity: 0.55, opacityJitter: 0.5, scatter: 3, alongJitter: 2,
      })],
    },
    {
      key: 'ink-ribbon', name: 'Ink ribbon', tags: ['ribbon', 'ink'],
      brush: { width: 8, dynamics: [pressureWidth(0.05)] },
      styles: () => [createStyle('ribbon', { capStart: 'tapered', capEnd: 'tapered', taper: 1.5 })],
    },
    {
      key: 'dry-brush', name: 'Dry brush', tags: ['ribbon', 'texture'],
      brush: { width: 24, dynamics: [pressureWidth(0.4), createCell('pressure', 'opacity', { min: 0.5, max: 1 })] },
      assets: [{ id: 'a_bi_drybrush', name: 'Dry brush (generated)', mime: 'image/png', dataUrl: bytesToDataUrl(dryBrushTexture(), 'image/png') }],
      styles: () => [createStyle('ribbon', { texture: 'a_bi_drybrush', tiling: 'byPoints', pointsPerTile: 2, capStart: 'butt', capEnd: 'tapered', taper: 1 })],
    },
    {
      key: 'spray', name: 'Spray', tags: ['particles', 'spray'],
      brush: { width: 40, dynamics: [pressureWidth(0.5), speedScatter(24), createCell('pressure', 'density', { min: 0.3, max: 1 })] },
      curves: [curve('crv_bi_edges', 'Edges', 'edges'), curve('crv_bi_even2', 'Even', 'even')],
      styles: () => [createStyle('particles', {
        profileA: 'crv_bi_edges', profileB: 'crv_bi_even2', density: 0.35, dotSize: 0.9, sizeJitter: 0.5, opacity: 0.7, scatter: 10, alongJitter: 6,
      })],
    },
    {
      key: 'hairline', name: 'Hairline', tags: ['line', 'clean'],
      brush: { width: 1.5, dynamics: [pressureWidth(0.7)] },
      styles: () => [createStyle('line')],
    },
  ];
}

/**
 * The owner's own brushes (see ownerBrushes.ts), shipped as the first built-ins. They also seed new
 * projects (startDocument.ts).
 */
export function ownerStarters(): BrushPreset[] {
  return (OWNER_BRUSHES as BrushPreset[]).map((src) => {
    const p = structuredClone(src) as BrushPreset;
    p.id = `builtin-own-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    p.folder = 'Built-in';
    p.favourite = false;
    p.created = DATE.toISOString();
    p.modified = DATE.toISOString();
    delete p.thumbnail;
    p.builtIn = true;
    return p;
  });
}

let cache: BrushPreset[] | null = null;

/** The built-in presets (cached). */
export function starterPresets(): BrushPreset[] {
  if (cache) return cache;
  const shipped = defs().map((d) => {
    const look: Look = { id: `lk_bi_${d.key}`, name: d.name, styles: d.styles({}) };
    const { id: _i, name: _n, color: _c, ...brush } = createBrush(d.brush);
    const p = buildPreset({
      id: `builtin-${d.key}`, name: d.name, brush, look, curves: d.curves ?? [], assets: d.assets ?? [],
      pen: { stabiliser: 'off', stringLength: 30, pressureSmoothing: 0 }, wet: { wet: 0, push: 0 },
      tags: d.tags, folder: 'Built-in', now: DATE,
    });
    p.builtIn = true;
    return p;
  });
  cache = [...ownerStarters(), ...shipped];
  return cache;
}

export const isBuiltInId = (id: string) => id.startsWith('builtin-');
