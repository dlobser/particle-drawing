/**
 * Viewport layouts (spec "cameras"): render only (default), split with a draggable divider (side by
 * side or stacked), work only. Tap Space over a view to maximise it, tap again to restore.
 * The small bar in the corner holds the layout buttons and the render camera padlock.
 */
import { useEffect, useRef } from 'react';
import './view3d.css';
import './autoRelock';
import { Viewport } from '../shell/Viewport';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { setCameraLockCheck } from '../gizmo/selectionGizmo';
import { useView3d, visiblePanes, type ViewLayout } from './view3dStore';
import { WorkPane } from './WorkPane';

let installed = false;
/** Session wiring: relock the render camera and reset the active surface when a file loads. */
function installView3dSession() {
  if (installed) return;
  installed = true;
  docStore.subscribe((c) => {
    if (c.reset) useView3d.setState({ renderCamUnlocked: false, activeSurfaceId: null });
  });
  setCameraLockCheck(() => !useView3d.getState().renderCamUnlocked);
}

export function ViewportLayout() {
  const layout = useView3d((s) => s.layout);
  const maximised = useView3d((s) => s.maximised);
  const splitDir = useView3d((s) => s.splitDir);
  const ratio = useView3d((s) => s.splitRatio);
  const unlocked = useView3d((s) => s.renderCamUnlocked);
  const panes = visiblePanes({ layout, maximised });
  const boxRef = useRef<HTMLDivElement>(null);
  useEditor((s) => s.revision);

  useEffect(() => {
    installView3dSession();
    // Space tap (press + release quickly, no drag in between) maximises the view under the cursor
    let down = 0;
    let used = false;
    const kd = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      down = performance.now();
      used = false;
    };
    const pd = () => {
      if (down) used = true;
    };
    const ku = (e: KeyboardEvent) => {
      if (e.key !== ' ' || !down) return;
      const quick = performance.now() - down < 250 && !used;
      down = 0;
      if (!quick) return;
      const s = useView3d.getState();
      useView3d.setState({ maximised: s.maximised ? null : s.activePane });
      requestRender();
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('pointerdown', pd, true);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('pointerdown', pd, true);
    };
  }, []);

  useEffect(() => requestRender(), [layout, maximised, splitDir, ratio]);

  const startDivider = (e: React.PointerEvent) => {
    e.preventDefault();
    const box = boxRef.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const r = splitDir === 'row' ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height;
      useView3d.setState({ splitRatio: Math.min(0.9, Math.max(0.1, r)) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const showRender = panes.includes('render');
  const showWork = panes.includes('work');
  const split = showRender && showWork;
  const setLayout = (l: ViewLayout) => useView3d.setState({ layout: l, maximised: null });

  return (
    <div className={`pd-vlayout pd-vlayout-${splitDir}`} ref={boxRef}>
      <div className="pd-vpane" style={{ display: showRender ? 'flex' : 'none', flex: split ? `${ratio} 1 0` : '1 1 0' }} onPointerEnter={() => useView3d.setState({ activePane: 'render' })}>
        <Viewport />
        <div className="pd-vbar">
          <button className={`pd-vbtn ${unlocked ? 'pd-vbtn-alert' : ''}`} title={unlocked ? 'Render camera unlocked: click to lock' : 'Render camera locked: click to unlock'} onClick={() => useView3d.setState({ renderCamUnlocked: !unlocked })}>
            {unlocked ? '🔓' : '🔒'}
          </button>
        </div>
      </div>
      {split ? <div className={`pd-vdivider pd-vdivider-${splitDir}`} onPointerDown={startDivider} onDoubleClick={() => useView3d.setState({ splitDir: splitDir === 'row' ? 'column' : 'row' })} title="Drag to resize; double-click to stack / side by side" /> : null}
      {showWork ? (
        <div className="pd-vpane" style={{ flex: split ? `${1 - ratio} 1 0` : '1 1 0' }} onPointerEnter={() => useView3d.setState({ activePane: 'work' })}>
          <WorkPane />
        </div>
      ) : null}
      <div className="pd-vlayout-bar">
        {(['render', 'split', 'work'] as ViewLayout[]).map((l) => (
          <button key={l} className={`pd-vbtn ${layout === l && !maximised ? 'pd-vbtn-on' : ''}`} onClick={() => setLayout(l)} title={`${l === 'render' ? 'Render camera only' : l === 'split' ? 'Split: render + work camera' : 'Work camera only'}`}>
            {l === 'render' ? 'Render' : l === 'split' ? 'Split' : 'Work'}
          </button>
        ))}
      </div>
    </div>
  );
}
