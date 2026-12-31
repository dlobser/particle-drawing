/**
 * Wet brush (spec "smear", Wet brush): with `wet` > 0 a normal brush runs the smear pick-up while
 * drawing, so the stroke stores carried colour + load channels and the engine tints it
 * (modifiers/smearWet.mod.ts). With `push` > 0 it also lays a light smear along itself over the
 * lines it crossed. Registered into the brush hooks (editor/drawing/brushHooks.ts).
 */
import { addStroke, newId, type Id, type PenSample, type Stroke, type Vec3 } from '../../core';
import { pickupAlongPath } from '../../engine/smear/math';
import { registerBrushHook } from '../drawing/brushHooks';
import { ensureDrawingForStroke } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { activeDrawing, docStore } from '../state/session';
import { buildSmearStroke, captureSmear, channelFrom, polylineCurve, type SmearSample, type TargetInk } from './capture';
import { gatherInks, surfaceWorld, useSmear, xf } from './state';

interface WetState {
  surfaceId: Id;
  world: ArrayLike<number>;
  scale: number;
  radiusLocal: number;
  inks: TargetInk[];
  samples: SmearSample[];
}
let st: WetState | null = null;

registerBrushHook({
  id: 'wet',
  begin(info) {
    const s = useSmear.getState();
    if (!(s.wet > 0) && !(s.push > 0)) {
      st = null;
      return;
    }
    const world = surfaceWorld(info.surfaceId);
    const unit = info.unitScale && info.unitScale > 0 ? info.unitScale : 1;
    st = {
      surfaceId: info.surfaceId, world, scale: Math.hypot(world[0], world[1], world[2]) || 1,
      // the smear reach is its own setting, so a thin line can smudge a wide band around itself
      // (the wet radius is in brush units; the brush width is already in surface units)
      radiusLocal: Math.max(0.5 * unit, s.wetRadius > 0 ? s.wetRadius * unit : info.brush.width / 2), inks: gatherInks(s.targets), samples: [],
    };
  },
  sample(s: PenSample, local: Vec3) {
    if (!st) return;
    const sm = useSmear.getState();
    // with an explicit wet radius, pen pressure scales the reach the way the smear tool does
    const rk = sm.wetRadius > 0 && sm.pressureRadius && s.pressure > 0 ? 0.35 + 0.65 * s.pressure : 1;
    const r = st.radiusLocal * rk;
    st.samples.push({
      local: [local[0], local[1], local[2]], world: xf(st.world, local),
      radiusLocal: r, radiusWorld: r * st.scale, strength: 0.6 * useSmear.getState().push * (s.pressure > 0 ? 0.5 + s.pressure : 1),
    });
  },
  finish(stroke: Stroke) {
    const w = st;
    st = null;
    if (!w || w.samples.length < 2) return;
    const s = useSmear.getState();
    const cap = captureSmear(w.samples, w.inks, s);
    if (s.wet > 0) {
      const n = w.samples.length;
      const u = new Float64Array(n);
      let L = 0;
      for (let i = 1; i < n; i++) {
        const a = w.samples[i - 1].local, b = w.samples[i].local;
        L += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        u[i] = L;
      }
      for (let i = 0; i < n; i++) u[i] = L > 0 ? u[i] / L : 0;
      // the wet brush starts empty: it shows only what it picked up
      const res = pickupAlongPath(n, (i) => (i ? (u[i] - u[i - 1]) * L : 0), (i) => {
        // reuse the capture's colour search per sample
        const one = captureSmear([w.samples[i]], w.inks, { pickup: 1, runOut: 0 });
        return one.targets.length ? [one.carried[0], one.carried[1], one.carried[2]] : null;
      }, s.pickup, s.runOut);
      stroke.channels = {
        ...stroke.channels,
        carriedR: channelFrom(Array.from({ length: n }, (_, i) => res.carried[i * 3]), u),
        carriedG: channelFrom(Array.from({ length: n }, (_, i) => res.carried[i * 3 + 1]), u),
        carriedB: channelFrom(Array.from({ length: n }, (_, i) => res.carried[i * 3 + 2]), u),
        load: channelFrom(res.load, u),
      };
      stroke.wet = { amount: s.wet };
    }
    if (s.push > 0 && cap.targets.length) {
      const home = activeDrawing();
      const d = home && ensureDrawingForStroke(home.layer.id, useEditor.getState().frame);
      if (!home || !d) return;
      const smear = buildSmearStroke(
        { id: newId('k'), surface: w.surfaceId, seed: stroke.seed ^ 0x5bd1, color: stroke.color, curve: polylineCurve(w.samples, 2) },
        w.samples, cap, { ...s, dragLength: s.dragLength * 0.5 },
      );
      docStore.execute(addStroke(smear, home.layer.id, d.id, 'Wet push'));
    }
  },
});
