/**
 * Animate On dialog (spec "drawon"). Opens with the settings last used on the selected strokes
 * (from their setup record) or the last settings used anywhere. Live preview: the run is applied
 * inside a cancelled gesture and the range loops while settings change. Apply = Replace (default)
 * or Add After, one undo step; hand-changed keys are listed with wipe (default) or keep.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { pickViewportPoint } from './pickPoint';
import { createRoot, type Root } from 'react-dom/client';
import '../keys/keys.css';
import type { Id } from '../../core';
import { RESPONSE_PRESETS } from '../../curves/presets';
import { CurveEditor } from '../widgets/CurveEditor';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { gatherFacts } from './facts';
import { DEFAULT_SETTINGS, planAnimateOn, type AnimateOnSettings } from './plan';
import { clearAnimateOnCommand, findHandEdits, findRecordFor, runAnimateOnCommand } from './setup';
import { applyExposureFix, shortDrawings, type ExposureFix } from './exposure';
import { timelineCommand } from '../frames/timelineCommand';
import type { PDDocument } from '../../core';

const LAST_KEY = 'pd.animateOn.last.v1';
const PRESETS_KEY = 'pd.animateOn.presets.v1';
/** What to do when the strokes' drawing ends before the animation (remembered; default extend). */
const EXPOSURE_KEY = 'pd.animateOn.exposure.v1';
const SHAPE_DEFAULT = { keys: [[0, 0.2, 0, 0], [0.8, 1, 0, 0], [1, 1.6, 0, 0]] } as AnimateOnSettings['customEase'];

function load<T>(k: string): T | null {
  try {
    const s = localStorage.getItem(k);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}
function save(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

function ctx() {
  const s = docStore.doc.settings;
  return { fps: s.fps, playhead: useEditor.getState().frame, rangeStart: typeof s.rangeIn === 'number' ? (s.rangeIn as number) : 0 };
}

function Dialog({ strokes, onClose }: { strokes: Id[]; onClose(): void }) {
  const record = useMemo(() => findRecordFor(docStore.doc, strokes), [strokes]);
  const [s, setS] = useState<AnimateOnSettings>(() => {
    const base = { ...DEFAULT_SETTINGS, fitEnd: Math.max(1, docStore.doc.settings.frames - 1) };
    return { ...base, ...(load<AnimateOnSettings>(LAST_KEY) ?? {}), ...(record?.settings ?? {}) };
  });
  const handEdits = useMemo(() => findHandEdits(docStore.doc, strokes), [strokes]);
  const [wipeHand, setWipeHand] = useState(true);
  const [preview, setPreview] = useState(true);
  const [picking, setPicking] = useState(false);
  const pick = async () => {
    setPicking(true);
    const p = await pickViewportPoint();
    setPicking(false);
    if (p) setS((cur) => ({ ...cur, point: [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] }));
  };
  const [presets, setPresets] = useState<Record<string, AnimateOnSettings>>(() => load(PRESETS_KEY) ?? {});
  const startFrame = useRef(useEditor.getState().frame);
  const previewing = useRef(false);
  const set = (p: Partial<AnimateOnSettings>) => setS((o) => ({ ...o, ...p }));

  const facts = useMemo(() => gatherFacts(docStore.doc, strokes, startFrame.current), [strokes]);
  const plan = planAnimateOn(facts, s, { ...ctx(), playhead: startFrame.current });
  const t0 = Math.min(...plan.map((p) => p.start)), t1 = Math.max(...plan.map((p) => p.end));
  // the timeline as it was when the dialog opened (the preview may already have extended it)
  const baseLayers = useMemo(() => ({ layers: JSON.parse(JSON.stringify(docStore.doc.layers)) }) as unknown as PDDocument, []);
  const shorts = shortDrawings(baseLayers, strokes, t1);
  const [fix, setFix] = useState<ExposureFix>(() => load<ExposureFix>(EXPOSURE_KEY) ?? 'extend');
  const exposureFix = shorts.length ? fix : 'leave';
  /** The timeline change (if any) and the keys, executed in the current gesture. */
  const runAll = (mode: 'replace' | 'addAfter') => {
    if (exposureFix !== 'leave') docStore.execute(timelineCommand('Animate On exposure', (d) => applyExposureFix(d, exposureFix, strokes, t1)));
    docStore.execute(runAnimateOnCommand(facts, s, { ...ctx(), playhead: startFrame.current }, { mode, wipeHandEdits: wipeHand }));
  };

  const stopPreview = () => {
    if (previewing.current) {
      docStore.cancelGesture();
      previewing.current = false;
    }
  };

  // live preview: apply inside a gesture (cancelled on every change) and loop the range
  useEffect(() => {
    stopPreview();
    if (!preview) {
      useEditor.getState().setFrame(startFrame.current);
      return;
    }
    docStore.beginGesture('Animate On preview');
    previewing.current = true;
    runAll('replace');
    let raf = 0;
    const began = performance.now();
    const fps = docStore.doc.settings.fps;
    const span = Math.max(1, t1 - t0 + 8);
    const tick = () => {
      const f = t0 + (((performance.now() - began) / 1000) * fps) % span;
      useEditor.getState().setFrame(Math.max(0, Math.floor(f)));
      requestRender();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(s), preview, wipeHand, exposureFix]);

  useEffect(() => () => stopPreview(), []);

  const finish = (mode: 'replace' | 'addAfter' | 'cancel') => {
    stopPreview();
    useEditor.getState().setFrame(startFrame.current);
    if (mode !== 'cancel') {
      // one undo step: the exposure change and the keys
      docStore.beginGesture(mode === 'replace' ? 'Animate On' : 'Animate On (add after)');
      runAll(mode);
      docStore.endGesture();
      save(LAST_KEY, s);
      if (shorts.length) save(EXPOSURE_KEY, fix);
      requestRender();
    }
    onClose();
  };

  const sel = <K extends keyof AnimateOnSettings>(k: K, opts: [string, string][]) => (
    <select className="pd-select" value={String(s[k])} onChange={(e) => set({ [k]: e.target.value } as Partial<AnimateOnSettings>)}>
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  const num = <K extends keyof AnimateOnSettings>(k: K, step = 1, title?: string) => (
    <input className="pd-num-small" type="number" step={step} title={title} value={Number(s[k])} onChange={(e) => set({ [k]: Number(e.target.value) } as Partial<AnimateOnSettings>)} />
  );

  if (picking) {
    return (
      <div className="pd-pick-hint" style={{ position: 'fixed', top: 48, left: '50%', transform: 'translateX(-50%)', zIndex: 1000, background: 'var(--pd-panel, #2a2b30)', border: '1px solid var(--pd-border, #444)', borderRadius: 6, padding: '6px 12px' }}>
        Click in the viewport to place the point (Esc cancels)
      </div>
    );
  }
  return (
    <div className="pd-modal-back" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') finish('cancel'); }}>
      <div className="pd-modal pd-animon">
        <h3>Animate On <span className="pd-muted">{strokes.length} stroke(s){record ? ' · re-run: opened with the last settings' : ''}</span></h3>
        <div className="pd-animon-grid">
          <label>Reveal</label>
          <div>{sel('reveal', [['whole', 'Whole line'], ['segment', 'Segment']])}
            {s.reveal === 'segment' ? <> length {num('segLength', 0.01)} <label><input type="checkbox" checked={s.segUnits} onChange={(e) => set({ segUnits: e.target.checked })} /> units</label></> : null}</div>
          <label>Timing</label>
          <div>{sel('timing', [['speed', 'Speed'], ['duration', 'Fixed duration'], ['fit', 'Fit to range'], ['asDrawn', 'As drawn']])}
            {s.timing === 'speed' ? <> {num('speed', 10)} units/s</> : null}
            {s.timing === 'duration' ? <> {num('duration')} frames</> : null}
            {s.timing === 'fit' ? <> {num('fitStart')} to {num('fitEnd')}</> : null}
            {s.timing === 'asDrawn' ? <span className="pd-muted"> replays the recorded hand speed</span> : null}</div>
          <label>Order</label>
          <div>{sel('order', [['together', 'All at once'], ['sequence', 'One after another'], ['stagger', 'Staggered overlap']])}
            {s.order === 'stagger' ? <> overlap {num('overlap')} {sel('overlapUnit', [['frames', 'frames'], ['percent', '%']])}</> : null}</div>
          <label>Sequence by</label>
          <div>{sel('sequence', [['drawn', 'Order drawn'], ['outliner', 'Outliner order'], ['leftRight', 'Left to right'], ['topBottom', 'Top to bottom'], ['nearFar', 'Near to far'], ['distance', 'Distance from point'], ['random', 'Random']])}
            {s.sequence === 'distance' ? <> x <input className="pd-num-small" type="number" value={s.point[0]} onChange={(e) => set({ point: [Number(e.target.value), s.point[1]] })} /> y <input className="pd-num-small" type="number" value={s.point[1]} onChange={(e) => set({ point: [s.point[0], Number(e.target.value)] })} /> <button className="pd-btn pd-small" title="Pick the point with the mouse in the viewport" onClick={() => void pick()}>Pick</button></> : null}
            {s.sequence === 'random' ? <> seed {num('seed')}</> : null}</div>
          <label>Direction</label>
          <div>{sel('direction', [['forward', 'Forward'], ['reverse', 'Reverse'], ['alternate', 'Alternate'], ['fromCenter', 'From centre']])}</div>
          <label>Easing</label>
          <div>{sel('easing', [['linear', 'Linear'], ['easeIn', 'Ease in'], ['easeOut', 'Ease out'], ['easeInOut', 'Ease in-out'], ['custom', 'Custom curve']])}</div>
          {s.easing === 'custom' ? <><label /><div><CurveEditor value={s.customEase} onChange={(c) => set({ customEase: c })} presets={RESPONSE_PRESETS} yRange={[-0.2, 1.3]} height={90} /></div></> : null}
          <label>Start</label>
          <div>{sel('start', [['playhead', 'At playhead'], ['rangeStart', 'At range start'], ['drawingStart', "At each stroke's drawing"]])}</div>
          <label>Exit</label>
          <div>{sel('exit', [['none', 'None'], ['drawOff', 'Draw off']])}{s.exit === 'drawOff' ? <> after hold {num('hold')} frames</> : null}</div>
          <label>Shape</label>
          <div>
            <label><input type="checkbox" checked={!!s.shape} onChange={(e) => set({ shape: e.target.checked ? SHAPE_DEFAULT : null })} /> head-to-tail shape</label>
            {s.shape ? <>
              {s.reveal === 'whole' ? <> over {num('shapeLength', 0.01)}</> : null}
              <div className="pd-animon-targets">{['width', 'opacity', 'scatter', 'density', 'dotSize'].map((t) => (
                <label key={t}><input type="checkbox" checked={s.shapeTargets.includes(t)} onChange={(e) => set({ shapeTargets: e.target.checked ? [...s.shapeTargets, t] : s.shapeTargets.filter((x) => x !== t) })} /> {t}</label>
              ))}</div>
              <CurveEditor value={s.shape} onChange={(c) => set({ shape: c })} yRange={[0, 2]} height={80} label="tail → head" />
            </> : null}
          </div>
        </div>
        <p className="pd-muted">Frames {t0.toFixed(1)} – {t1.toFixed(1)}.</p>
        {shorts.length ? (
          <div className="pd-animon-redo pd-animon-exposure">
            <b>The drawing is shorter than the animation.</b>{' '}
            {shorts.length === 1
              ? <>These strokes are in a drawing shown on frames {shorts[0].drawing.start}–{shorts[0].drawing.start + shorts[0].drawing.length - 1}; the animation runs to frame {shorts[0].needEnd}.</>
              : <>{shorts.length} drawings holding these strokes end before frame {shorts[0].needEnd}, where the animation ends.</>}
            <div>
              <select className="pd-select" value={fix} onChange={(e) => setFix(e.target.value as ExposureFix)} title="Remembered for next time">
                <option value="extend">Extend the drawing's exposure to frame {shorts[0].needEnd}{shorts.some((x) => x.pushesLater) ? ' (later drawings move later)' : ''}</option>
                <option value="persistent">Move the strokes to a persistent layer (shown on every frame)</option>
                <option value="leave">Leave it (the line disappears when its drawing ends)</option>
              </select>
            </div>
          </div>
        ) : null}
        {record || handEdits.length ? (
          <div className="pd-animon-redo">
            <b>Re-run:</b> Replace wipes every key the previous run made on these strokes.
            {handEdits.length ? (
              <div>
                {handEdits.length} key(s) changed or added by hand:{' '}
                <span className="pd-muted">{handEdits.slice(0, 6).map((h) => `${h.kind} @${h.t.toFixed(1)}`).join(', ')}{handEdits.length > 6 ? '…' : ''}</span>{' '}
                <select className="pd-select" value={wipeHand ? 'wipe' : 'keep'} onChange={(e) => setWipeHand(e.target.value === 'wipe')}>
                  <option value="wipe">wipe them too</option>
                  <option value="keep">keep them</option>
                </select>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="pd-animon-presets">
          <label><input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> Live preview</label>
          <select className="pd-select" value="" onChange={(e) => { const p = presets[e.target.value]; if (p) setS({ ...DEFAULT_SETTINGS, ...p }); }}>
            <option value="">Presets…</option>
            {Object.keys(presets).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button onClick={() => {
            const name = prompt('Preset name');
            if (!name) return;
            const next = { ...presets, [name]: s };
            setPresets(next);
            save(PRESETS_KEY, next);
          }}>Save preset</button>
        </div>
        <div className="pd-modal-buttons">
          <button className="pd-primary" onClick={() => finish('replace')} autoFocus>{record ? 'Replace' : 'Apply'}</button>
          {record ? <button onClick={() => finish('addAfter')}>Add After</button> : null}
          <button onClick={() => finish('cancel')}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

export function openAnimateOn(strokes: Id[]) {
  if (!strokes.length) {
    useEditor.setState({ message: 'Animate On: select strokes first' });
    return;
  }
  closeAnimateOn();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(<Dialog strokes={strokes} onClose={closeAnimateOn} />);
}

export function closeAnimateOn() {
  const r = root, h = host;
  root = null;
  host = null;
  if (r) setTimeout(() => {
    r.unmount();
    h?.remove();
  });
}

export function clearAnimateOn(strokes: Id[]) {
  if (strokes.length) docStore.execute(clearAnimateOnCommand(strokes));
}
