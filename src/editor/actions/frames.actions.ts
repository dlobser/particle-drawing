/** Frames: flipping, playback, drawings/holds, cell ranges, layers, onion skin, in/out, audio (menu "Animate"). */
import { useEditor } from '../state/editorStore';
import { pickAndImportAudio } from '../frames/audio';
import { copyMeansCells, pasteMeansCells } from '../frames/clipContext';
import { useFrames } from '../frames/framesState';
import * as ops from '../frames/ops';
import { play } from '../frames/playback';
import { registerActions } from './registry';

const M = 'Animate';
const onion = () => useFrames.getState();

registerActions([
  // flipping
  { id: 'frames.prevFrame', label: 'Previous frame', menu: M, group: 'a-flip', order: 1, shortcut: 'ArrowLeft', run: () => ops.stepFrameOp(-1) },
  { id: 'frames.nextFrame', label: 'Next frame', menu: M, group: 'a-flip', order: 2, shortcut: 'ArrowRight', run: () => ops.stepFrameOp(1) },
  { id: 'frames.prevDrawing', label: 'Previous drawing', menu: M, group: 'a-flip', order: 3, shortcut: 'Alt+ArrowLeft', run: () => ops.stepDrawingOp(-1) },
  { id: 'frames.nextDrawing', label: 'Next drawing', menu: M, group: 'a-flip', order: 4, shortcut: 'Alt+ArrowRight', run: () => ops.stepDrawingOp(1) },
  { id: 'frames.first', label: 'First frame / in mark', menu: M, group: 'a-flip', order: 5, shortcut: 'Home', run: () => ops.goToEdge('start') },
  { id: 'frames.last', label: 'Last frame / out mark', menu: M, group: 'a-flip', order: 6, shortcut: 'End', run: () => ops.goToEdge('end') },
  // playback
  { id: 'frames.play', label: 'Play forward', menu: M, group: 'b-play', order: 10, run: () => play(1) },
  { id: 'frames.playBack', label: 'Play backwards', menu: M, group: 'b-play', order: 11, shortcut: 'Alt+Shift+P', run: () => play(-1) },
  { id: 'frames.loopMode', label: 'Cycle loop / ping-pong / once', menu: M, group: 'b-play', order: 12, run: () => {
    const order = ['loop', 'pingpong', 'once'] as const;
    const f = useFrames.getState();
    f.setPrefs({ loop: order[(order.indexOf(f.loop) + 1) % 3] });
    useEditor.setState({ message: `Playback: ${useFrames.getState().loop}` });
  } },
  { id: 'frames.useRange', label: 'Play in–out range only', menu: M, group: 'b-play', order: 13, run: () => useFrames.getState().setPrefs({ useRange: !useFrames.getState().useRange }) },
  { id: 'frames.realtime', label: 'Real-time playback (drop frames)', menu: M, group: 'b-play', order: 14, run: () => useFrames.getState().setPrefs({ realtime: !useFrames.getState().realtime }) },
  { id: 'frames.setIn', label: 'Set in mark', menu: M, group: 'b-play', order: 15, shortcut: 'Alt+I', run: () => ops.setInMark() },
  { id: 'frames.setOut', label: 'Set out mark', menu: M, group: 'b-play', order: 16, shortcut: 'Alt+O', run: () => ops.setOutMark() },
  { id: 'frames.clearRange', label: 'Clear in/out marks', menu: M, group: 'b-play', order: 17, run: () => ops.clearRange() },
  { id: 'frames.marker', label: 'Add marker…', menu: M, group: 'b-play', order: 18, run: () => {
    const label = window.prompt('Marker note', '');
    if (label !== null) ops.addMarkerOp(label);
  } },
  // drawings
  { id: 'frames.newDrawing', label: 'New drawing', menu: M, group: 'c-draw', order: 20, shortcut: 'Alt+N', run: ops.newDrawingOp },
  { id: 'frames.duplicateDrawing', label: 'Duplicate drawing', menu: M, group: 'c-draw', order: 21, shortcut: 'Alt+D', run: ops.duplicateDrawingOp },
  { id: 'frames.blankFrame', label: 'Blank frame', menu: M, group: 'c-draw', order: 22, shortcut: 'Alt+B', run: ops.blankFrameOp },
  { id: 'frames.holdLonger', label: 'Hold longer', menu: M, group: 'c-draw', order: 23, shortcut: 'Alt+Shift+ArrowRight', run: () => ops.holdOp(1) },
  { id: 'frames.holdShorter', label: 'Hold shorter', menu: M, group: 'c-draw', order: 24, shortcut: 'Alt+Shift+ArrowLeft', run: () => ops.holdOp(-1) },
  { id: 'frames.deleteCells', label: 'Delete cells', menu: M, group: 'c-draw', order: 25, run: () => ops.deleteCellsOp(false) },
  { id: 'frames.rippleDelete', label: 'Delete cells and close gap', menu: M, group: 'c-draw', order: 26, run: () => ops.deleteCellsOp(true) },
  // ranges
  { id: 'frames.ones', label: 'Set on ones', menu: M, group: 'd-range', order: 30, run: () => ops.onNOp(1) },
  { id: 'frames.twos', label: 'Set on twos', menu: M, group: 'd-range', order: 31, run: () => ops.onNOp(2) },
  { id: 'frames.threes', label: 'Set on threes', menu: M, group: 'd-range', order: 32, run: () => ops.onNOp(3) },
  { id: 'frames.reverse', label: 'Reverse cells', menu: M, group: 'd-range', order: 33, run: ops.reverseOp },
  { id: 'frames.retime', label: 'Stretch / retime cells…', menu: M, group: 'd-range', order: 34, run: () => {
    const v = window.prompt('Retime factor (2 = twice as long, 0.5 = half)', '2');
    if (v) ops.retimeOp(Number(v));
  } },
  // Ctrl+C / X / V are shared with the stroke clipboard: clipContext says which one they mean right now
  { id: 'frames.copyCells', label: 'Copy cells', menu: M, group: 'd-range', order: 35, shortcut: 'Ctrl+C', enabled: copyMeansCells, run: () => ops.copyCellsOp() },
  { id: 'frames.cutCells', label: 'Cut cells', menu: M, group: 'd-range', order: 36, shortcut: 'Ctrl+X', enabled: copyMeansCells, run: () => ops.copyCellsOp(true) },
  { id: 'frames.pasteCells', label: 'Paste cells at playhead', menu: M, group: 'd-range', order: 37, shortcut: 'Ctrl+V', enabled: pasteMeansCells, run: ops.pasteCellsOp },
  // layers
  { id: 'frames.layer.new', label: 'New layer', menu: M, group: 'e-layer', order: 40, run: () => ops.newLayerOp(false) },
  { id: 'frames.layer.newPersistent', label: 'New persistent layer', menu: M, group: 'e-layer', order: 41, run: () => ops.newLayerOp(true) },
  { id: 'frames.layer.duplicate', label: 'Duplicate layer', menu: M, group: 'e-layer', order: 42, run: ops.duplicateLayerOp },
  { id: 'frames.layer.mergeDown', label: 'Merge layer down', menu: M, group: 'e-layer', order: 43, run: ops.mergeDownOp },
  { id: 'frames.layer.delete', label: 'Delete layer', menu: M, group: 'e-layer', order: 44, run: () => ops.deleteLayerOp() },
  { id: 'frames.audio.import', label: 'Import audio…', menu: M, group: 'e-layer', order: 45, run: pickAndImportAudio },
  // onion skin
  { id: 'frames.onion', label: 'Toggle onion skin', menu: M, group: 'f-onion', order: 50, shortcut: 'O', run: () => onion().setOnion({ enabled: !onion().onion.enabled }) },
  { id: 'frames.onionMore', label: 'Onion skin: one more back', menu: M, group: 'f-onion', order: 51, shortcut: 'Alt+=', run: () => onion().setOnion({ enabled: true, prev: onion().onion.prev + 1 }) },
  { id: 'frames.onionLess', label: 'Onion skin: one fewer back', menu: M, group: 'f-onion', order: 52, shortcut: 'Alt+-', run: () => onion().setOnion({ prev: onion().onion.prev - 1 }) },
  { id: 'frames.onionAhead', label: 'Onion skin: one more ahead', menu: M, group: 'f-onion', order: 53, run: () => onion().setOnion({ enabled: true, next: onion().onion.next + 1 }) },
  { id: 'frames.onionAheadLess', label: 'Onion skin: one fewer ahead', menu: M, group: 'f-onion', order: 54, run: () => onion().setOnion({ next: onion().onion.next - 1 }) },
]);
