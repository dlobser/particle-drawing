/**
 * Playback driver. Runs while useEditor.playing is true (any Play button or shortcut), replacing the
 * viewport's simple built-in advance: forward/backward, loop / ping-pong / once, optional in-out range,
 * real-time (drops frames to keep sync, audio follows) or every-frame (never skips, at most fps).
 */
import { useEditor } from '../state/editorStore';
import { docStore, playbackDriver, requestRender } from '../state/session';
import { playAudioFrom, scrubAudio, stopAudio } from './audio';
import { useFrames } from './framesState';
import { stepFrame, stepFrames, type PlayRange } from './playbackMath';

playbackDriver.external = true;

export function playRange(): PlayRange {
  const s = docStore.doc.settings;
  const last = Math.max(0, s.frames - 1);
  if (!useFrames.getState().useRange) return { lo: 0, hi: last };
  const lo = typeof s.rangeIn === 'number' ? Math.max(0, Math.min(last, s.rangeIn)) : 0;
  const hi = typeof s.rangeOut === 'number' ? Math.max(lo, Math.min(last, s.rangeOut)) : last;
  return { lo, hi };
}

let raf = 0;
let t0 = 0;
let startFrame = 0;
let stepsDone = 0;
let lastStep = 0;
let dir: 1 | -1 = 1;
let frameNow = 0;

function audioAllowed() {
  return useFrames.getState().realtime && dir > 0;
}

function start() {
  cancelAnimationFrame(raf);
  dir = useFrames.getState().direction;
  const range = playRange();
  frameNow = useEditor.getState().frame;
  if (frameNow < range.lo || frameNow > range.hi) frameNow = dir > 0 ? range.lo : range.hi;
  useEditor.getState().setFrame(frameNow);
  startFrame = frameNow;
  t0 = performance.now();
  lastStep = t0;
  stepsDone = 0;
  if (audioAllowed()) playAudioFrom(docStore.doc, frameNow);
  raf = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
  stopAudio();
  useFrames.setState({ direction: 1 });
}

function tick(now: number) {
  raf = requestAnimationFrame(tick);
  const st = useEditor.getState();
  if (!st.playing) return;
  const fps = Math.max(1, docStore.doc.settings.fps);
  const { loop, realtime } = useFrames.getState();
  const range = playRange();
  // the user scrubbed while playing: continue from there
  if (st.frame !== frameNow) {
    frameNow = st.frame;
    startFrame = frameNow;
    t0 = now;
    stepsDone = 0;
    if (audioAllowed()) playAudioFrom(docStore.doc, frameNow);
  }
  let n: number;
  if (realtime) {
    const due = Math.floor(((now - t0) / 1000) * fps);
    n = due - stepsDone;
    stepsDone = Math.max(stepsDone, due);
  } else {
    n = now - lastStep >= 1000 / fps - 1 ? 1 : 0;
  }
  if (n <= 0) return;
  lastStep = now;
  const s = n === 1 ? stepFrame(frameNow, dir, range, loop) : stepFrames(frameNow, dir, range, loop, n);
  frameNow = s.frame;
  dir = s.direction;
  st.setFrame(frameNow);
  requestRender();
  if (s.stopped) {
    useEditor.setState({ playing: false });
    return;
  }
  if (s.wrapped) {
    stopAudio();
    t0 = now;
    stepsDone = 0;
    startFrame = frameNow;
    if (audioAllowed()) playAudioFrom(docStore.doc, frameNow);
  }
  void startFrame;
}

useEditor.subscribe((s, p) => {
  if (s.playing && !p.playing) start();
  else if (!s.playing && p.playing) stop();
  else if (!s.playing && s.frame !== p.frame && useFrames.getState().scrubAudio && scrubbing) scrubAudio(docStore.doc, s.frame);
});

let scrubbing = false;
/** The Frames panel calls this while the playhead is dragged (sound follows only then). */
export function setScrubbing(on: boolean) {
  scrubbing = on;
  if (!on) stopAudio();
}

/** Play forward or backward (toggles off when already playing in that direction). */
export function play(direction: 1 | -1) {
  const st = useEditor.getState();
  if (st.playing && useFrames.getState().direction === direction) {
    useEditor.setState({ playing: false });
    return;
  }
  useFrames.setState({ direction });
  if (st.playing) start();
  else useEditor.setState({ playing: true });
}

export function stopPlayback() {
  useEditor.setState({ playing: false });
}
