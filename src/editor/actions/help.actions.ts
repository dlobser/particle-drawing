/** Help menu, plus a demo action that adds programmatic strokes (useful to check rendering). */
import { addStroke, buildChannelCurves, newSeed, newId, createBrush, createCell, type PenSample, type Stroke } from '../../core';
import { fitBezierPath } from '../../curves/fit';
import { activeDrawing, activeSurfaceId, docStore } from '../state/session';
import { registerActions } from './registry';

/** A synthetic pen gesture: a wave with rising then falling pressure. */
export function demoStroke(y: number, color: [number, number, number, number], lookId?: string): Stroke {
  const brush = createBrush({ width: 24, dynamics: [createCell('pressure', 'width', { min: 0.1, max: 1 }), createCell('speed', 'scatter', { min: 0, max: 8, mode: 'add' })] });
  const samples: PenSample[] = [];
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    samples.push({ x: -700 + t * 1400, y: y + Math.sin(t * Math.PI * 3) * 120, z: 0, pressure: Math.sin(t * Math.PI), tiltX: 0, tiltY: 0, twist: 0, t: i * 8 });
  }
  const seed = newSeed();
  const fit = fitBezierPath(samples.map((s) => [s.x, s.y, s.z]), { tolerance: 0.5 });
  return {
    id: newId('k'),
    kind: 'ink',
    surface: activeSurfaceId() ?? '',
    look: lookId ?? docStore.doc.settings.defaultLook,
    color,
    seed,
    curve: { type: 'bezier', closed: false, count: fit.path.points.length / 9, points: fit.path.points },
    channels: buildChannelCurves(samples, brush, seed),
  };
}

registerActions([
  {
    id: 'help.demo',
    label: 'Add demo strokes',
    menu: 'Help',
    order: 1,
    run(c) {
      const home = activeDrawing();
      if (!home?.drawing) return;
      const looks = c.store.doc.looks;
      c.store.beginGesture('Add demo strokes');
      c.store.execute(addStroke(demoStroke(250, [0.08, 0.08, 0.12, 1]), home.layer.id, home.drawing.id));
      c.store.execute(addStroke(demoStroke(0, [0.8, 0.15, 0.1, 1]), home.layer.id, home.drawing.id));
      c.store.execute(addStroke(demoStroke(-250, [0.1, 0.3, 0.8, 1], looks[1]?.id), home.layer.id, home.drawing.id));
      c.store.endGesture();
    },
  },
  {
    id: 'help.shortcuts',
    label: 'Navigation help',
    menu: 'Help',
    order: 2,
    run() {
      alert(
        'Wheel: zoom at cursor\nMiddle-drag or Space+drag: pan\nShift+Space+drag: rotate view\n[ ]: rotate view 15°\nShift+H: flip view\nCtrl+0: reset view\nB brush, V select, H pan\nCtrl+Z / Ctrl+Shift+Z: undo / redo\nTab: hide panels',
      );
    },
  },
]);
