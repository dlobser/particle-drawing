/**
 * Pane header (top left of each viewport pane): the "look through" camera picker, the padlock of the
 * render camera being looked through, and — when the pane shows a camera other than the one the
 * shot uses at this frame — a badge "viewing: X · shot uses: Y" with a "Use for shot" menu.
 * Choosing a camera here is view state only (never a document edit, never undoable).
 */
import { useEffect, useState } from 'react';
import type { CameraNode } from '../../core';
import { looksAwayFromShot, type QuickView } from '../../engine/scene/cameras';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { backToShot, cutToLookHere, lookThroughWork, setLook, applyLookToWholeShot } from './lookThrough';
import { cameraName, lookLabel, paneLook } from './paneControl';
import { currentScene } from './sceneCache';
import { useView3d, type PaneId } from './view3dStore';

const QUICK: [QuickView, string][] = [['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']];

export function PaneHeader({ pane }: { pane: PaneId }) {
  useEditor((s) => s.revision);
  useEditor((s) => s.frame);
  const look = useView3d((s) => s.look[pane]);
  const unlocked = useView3d((s) => s.renderCamUnlocked);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  const cams = docStore.doc.nodes.filter((n) => n.type === 'camera') as CameraNode[];
  const r = paneLook(pane, currentScene());
  const away = looksAwayFromShot(r);
  const shotName = cameraName(r.shotId);
  const value = r.kind === 'work' ? 'work' : r.followsShot ? 'shot' : `cam:${r.id}`;
  void look;

  const onPick = (v: string) => {
    if (v === 'work') lookThroughWork(pane);
    else if (v.startsWith('quick:')) lookThroughWork(pane, v.slice(6) as QuickView);
    else setLook(pane, v as 'shot' | `cam:${string}`);
  };
  const stop = (e: React.PointerEvent) => e.stopPropagation();

  return (
    <div className="pd-vbar pd-vhead" data-pd-pane={pane} onPointerDown={stop}>
      <select
        className="pd-vbtn pd-vpick"
        value={value}
        title="Look through: what this view shows (view only: never changes the shot or the document)"
        onChange={(e) => onPick(e.target.value)}
      >
        <option value="shot">{`Shot (follows cuts) · ${shotName}`}</option>
        {cams.map((c) => (
          <option key={c.id} value={`cam:${c.id}`}>{c.name}</option>
        ))}
        <option value="work">Work camera</option>
        <optgroup label="Work camera, orthographic">
          {QUICK.map(([q, l]) => (
            <option key={q} value={`quick:${q}`}>{l}</option>
          ))}
        </optgroup>
      </select>
      {r.kind === 'camera' ? (
        <button
          className={`pd-vbtn ${unlocked ? 'pd-vbtn-alert' : ''}`}
          title={unlocked ? `${lookLabel(r)} unlocked: navigation and the manipulator move it. Click to lock` : `${lookLabel(r)} locked: navigation moves the view only. Click to unlock`}
          onClick={() => {
            useView3d.setState({ renderCamUnlocked: !unlocked });
            requestRender();
          }}
        >
          {unlocked ? '🔓' : '🔒'}
        </button>
      ) : null}
      {away ? (
        <span className="pd-vbadge" title="This view looks through a different camera from the one a render uses at this frame">
          viewing: <strong>{lookLabel(r)}</strong> · shot uses: <strong>{shotName}</strong>
          <button className="pd-vbtn pd-vbadge-btn" onClick={() => setMenu((m) => !m)} onPointerDown={stop}>Use for shot ▾</button>
          {menu ? (
            <span className="pd-vmenu" onPointerDown={stop}>
              <button onClick={() => { setMenu(false); cutToLookHere(pane); }}>Cut to this camera here</button>
              <button onClick={() => { setMenu(false); applyLookToWholeShot(pane); }}>Use this camera for the whole shot</button>
              <button onClick={() => { setMenu(false); backToShot(pane); }}>Back to shot</button>
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}
