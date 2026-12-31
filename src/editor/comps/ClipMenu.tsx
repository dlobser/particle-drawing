/**
 * Right-click menu of the Frames tab's clip lanes (state in comps/state.ts `menu`): open the comp, split,
 * duplicate, copy / cut / paste, delete, reverse, speed, loop mode, freeze frame, time remap and whether the
 * clip lives in this scene or is rendered separately. On an empty part of a comp layer: paste, add the comp
 * picked in the Comps panel.
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { findClip, type Clip, type ClipLoop } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import {
  addCompToTimeline, compName, copyClips, deleteClipsUi, duplicateClips, openClip, pasteClips, placeRefusal, promptSpeed, setLoop, setMode, splitClipsAtPlayhead,
  toggleFreezeHere, toggleRemap, toggleReverse,
} from './ops';
import { useCompsUi } from './state';
import './comps.css';

const LOOPS: [ClipLoop, string][] = [['none', 'Nothing'], ['hold', 'Hold the last frame'], ['loop', 'Loop'], ['pingpong', 'Ping-pong']];

function Item(p: { label: string; hint?: string; checked?: boolean; disabled?: boolean; title?: string; onClick(): void }) {
  return (
    <button
      className="pd-menu-item"
      disabled={p.disabled}
      title={p.title}
      onClick={() => {
        useCompsUi.setState({ menu: null });
        p.onClick();
      }}
    >
      <span>
        {p.checked !== undefined ? <span className="pd-menu-check">{p.checked ? '✓' : ''}</span> : null}
        {p.label}
      </span>
      {p.hint ? <span className="pd-muted">{p.hint}</span> : null}
    </button>
  );
}

const Sep = () => <div className="pd-menu-sep" />;
const Head = ({ children }: { children: ReactNode }) => <div className="pdc-menu-head">{children}</div>;

export function ClipMenu() {
  const menu = useCompsUi((s) => s.menu);
  useEditor((s) => s.revision);
  const ref = useRef<HTMLDivElement>(null);
  // keep the whole menu on screen: open upwards when it would run past the bottom (max-height scrolls the rest)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !menu) return;
    el.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const close = () => useCompsUi.setState({ menu: null });
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', key);
    };
  }, [menu]);
  if (!menu) return null;
  const d = docStore.doc;
  const clips = menu.clipIds.map((id) => findClip(d, id)?.clip).filter((c): c is Clip => !!c);
  const ids = clips.map((c) => c.id);
  const first = clips[0];
  const style = { left: Math.min(menu.x, window.innerWidth - 250), top: Math.min(menu.y, window.innerHeight - 40) };
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  const hasClipboard = !!useCompsUi.getState().clipboard?.clips.length;
  if (!first) {
    const pick = useCompsUi.getState().selectedComp;
    const why = pick ? placeRefusal(pick) : 'Pick a comp in the Comps panel first';
    return (
      <div ref={ref} className="pdc-menu" style={style} onPointerDown={stop}>
        <Item label="Paste clips here" hint="Ctrl+V" disabled={!hasClipboard} onClick={() => pasteClips(menu.frame, menu.layerId)} />
        <Item
          label={pick ? `Add "${compName(pick)}" here` : 'Add comp here'}
          disabled={!!why}
          title={why ?? undefined}
          onClick={() => pick && addCompToTimeline(pick, { kind: 'clip', layerId: menu.layerId, start: menu.frame })}
        />
      </div>
    );
  }
  const n = clips.length;
  const many = n > 1 ? ` (${n} clips)` : '';
  return (
    <div ref={ref} className="pdc-menu" style={style} onPointerDown={stop}>
      <Head>{n > 1 ? `${n} clips` : compName(first.comp)}</Head>
      <Item label="Open comp" hint="double-click" disabled={n > 1} onClick={() => openClip(first.id, Math.max(first.start, useEditor.getState().frame))} />
      <Sep />
      <Item label={`Split at playhead${many}`} hint="S" onClick={() => splitClipsAtPlayhead(ids)} />
      <Item label={`Duplicate${many}`} hint="Ctrl+D" onClick={() => duplicateClips(ids)} />
      <Item label="Copy" hint="Ctrl+C" onClick={() => copyClips(false, ids)} />
      <Item label="Cut" hint="Ctrl+X" onClick={() => copyClips(true, ids)} />
      <Item label="Paste at playhead" hint="Ctrl+V" disabled={!hasClipboard} onClick={() => pasteClips(undefined, menu.layerId)} />
      <Item label={`Delete${many}`} hint="Delete" onClick={() => deleteClipsUi(ids)} />
      <Sep />
      <Head>Time</Head>
      <Item label="Reverse" checked={first.reverse === true} onClick={() => toggleReverse(ids)} />
      <Item label="Speed…" hint={`${Math.round(Math.abs(first.speed) * 1000) / 10}%`} onClick={() => promptSpeed(ids)} />
      <Item label={first.freeze === true ? 'Unfreeze' : 'Freeze frame here'} checked={first.freeze === true} title="Hold the comp frame shown at the playhead for the whole clip" onClick={() => toggleFreezeHere(ids)} />
      <Item label="Time remap" checked={first.remap === true} title="Key the comp frame shown at each frame (Comp time in the Inspector)" onClick={() => toggleRemap(ids)} />
      <div className="pdc-menu-sub">Past the end of the comp</div>
      {LOOPS.map(([v, l]) => (
        <Item key={v} label={l} checked={(first.loop ?? 'none') === v} onClick={() => setLoop(ids, v)} />
      ))}
      <Sep />
      <Head>Draw it</Head>
      <Item label="In this scene" checked={first.mode !== 'render'} title="The comp's strokes join this comp's 3D scene and camera" onClick={() => setMode(ids, 'scene')} />
      <Item label="Rendered separately" checked={first.mode === 'render'} title="The comp is rendered through its own camera and placed here as a picture" onClick={() => setMode(ids, 'render')} />
    </div>
  );
}
