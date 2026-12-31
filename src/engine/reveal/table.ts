/** CPU side of the per-stroke parameter buffer: slot 0 = defaults, then one slot per stroke that needs one. */
import type { DynamicFeature } from '../../core/simpleMode';
import type { Stroke } from '../../core/types';
import { STROKE_PARAM_FLOATS, hasStrokeParams, packStrokeParams, writeDefaultParams } from './params';

/**
 * Extensions that write their own vec4s of a stroke's block (forces: 24-27, echo: 28-31) or reserve
 * whole slots for shared tables (the force table). `needsSlot` gives a stroke a slot even when it has
 * no reveal/dash; `pack` runs after the reveal/dash packing.
 */
export interface ParamExtension {
  id: string;
  /** Belongs to a dynamic feature: never gives a slot in simple mode (core/simpleMode.ts). */
  dynamic?: DynamicFeature;
  needsSlot(stroke: Stroke): boolean;
  pack(table: StrokeParamTable, slot: number, stroke: Stroke): void;
  /**
   * Whether what this extension packs makes the stroke's picture change with the frame time by itself
   * (the shaders read F.time), for the caches (tilecache/timeDependence.ts). Missing = always (conservative).
   */
  timeDependent?(stroke: Stroke): boolean;
  /** Which stroke of a clip instance it reads (modifiers/registry.ts instanceScopeOf; default by id). */
  instanceScope?: 'source' | 'view' | 'both';
}
export const paramExtensions: ParamExtension[] = [];
/** Extensions active in this evaluation (simple mode: the non-dynamic ones only). */
export function activeParamExtensions(simple: boolean | undefined): ParamExtension[] {
  return simple ? paramExtensions.filter((e) => !e.dynamic) : paramExtensions;
}
export function registerParamExtension(e: ParamExtension): void {
  const i = paramExtensions.findIndex((x) => x.id === e.id);
  if (i >= 0) paramExtensions[i] = e;
  else paramExtensions.push(e);
}

export class StrokeParamTable {
  data = new Float32Array(STROKE_PARAM_FLOATS * 64);
  private used = 1;
  /** Increments on begin() (extensions reserve shared slots once per generation). */
  generation = 0;
  /** Simple mode of the document being drawn (the engine sets a getter): dynamic extensions get no slot. */
  isSimple: () => boolean = () => false;

  /** Start a frame (slot 0 is the defaults). */
  begin() {
    this.used = 1;
    this.generation++;
    writeDefaultParams(this.data, 0);
  }

  private grow() {
    while (this.used * STROKE_PARAM_FLOATS > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
  }

  /** Reserve n whole slots (zeroed) for shared data; returns the first slot. */
  reserve(n: number): number {
    const first = this.used;
    this.used += n;
    this.grow();
    this.data.fill(0, first * STROKE_PARAM_FLOATS, this.used * STROKE_PARAM_FLOATS);
    return first;
  }

  /**
   * Pack an evaluated stroke; returns its slot (0 when it has nothing to say). `extSource` is the stroke
   * extensions look up (a symmetry copy's own reveal with its source stroke's forces / depth of field), or
   * a function choosing one per extension (clip instance strokes: engine/comps/instances.ts).
   */
  add(stroke: Stroke, length: number, seconds: number, extSource: Stroke | ((e: ParamExtension) => Stroke | undefined) = stroke): number {
    if (typeof extSource === 'function') return this.addPerExtension(stroke, length, seconds, extSource);
    const ext = activeParamExtensions(this.isSimple()).filter((e) => e.needsSlot(extSource));
    if (!hasStrokeParams(stroke) && !ext.length) return 0;
    const slot = this.used++;
    this.grow();
    packStrokeParams(this.data, slot, stroke, length, seconds);
    for (const e of ext) e.pack(this, slot, extSource);
    return slot;
  }

  private addPerExtension(stroke: Stroke, length: number, seconds: number, pick: (e: ParamExtension) => Stroke | undefined): number {
    const ext: [ParamExtension, Stroke][] = [];
    for (const e of activeParamExtensions(this.isSimple())) {
      const s = pick(e);
      if (s && e.needsSlot(s)) ext.push([e, s]);
    }
    if (!hasStrokeParams(stroke) && !ext.length) return 0;
    const slot = this.used++;
    this.grow();
    packStrokeParams(this.data, slot, stroke, length, seconds);
    for (const [e, s] of ext) e.pack(this, slot, s);
    return slot;
  }

  /** Bytes in use this frame. */
  get byteLength() {
    return this.used * STROKE_PARAM_FLOATS * 4;
  }
}
