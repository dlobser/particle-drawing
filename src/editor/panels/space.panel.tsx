/**
 * Space panel (spec "space"): the active surface, new surfaces, Follow View / Fixed page modes,
 * depth (slider, drag, typed, snapping) with size compensation, brush width mode, surface guides,
 * moving strokes between surfaces, Project Onto Surface and change of surface type.
 */
import { useState } from 'react';
import type { Id } from '../../core';
import { sceneCamera } from '../../engine/frameCamera';
import { useEditor } from '../state/editorStore';
import { activeLayerId, activeSurfaceId, docStore } from '../state/session';
import { editProperty } from '../state/edit';
import { workCamera } from '../viewport3d/paneControl';
import { currentScene } from '../viewport3d/sceneCache';
import {
  changeSurfaceType, createSurfaceInView, depthMove, moveStrokesToSurface, nodeDepth, projectStrokesOntoSurface,
} from '../viewport3d/sceneCommands';
import { useView3d } from '../viewport3d/view3dStore';
import { NumberField } from '../widgets/NumberField';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pd-row">
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

function SpacePanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.frame);
  const selection = useEditor((s) => s.selection);
  const v3 = useView3d();
  const [wrap, setWrap] = useState<'keep' | 'wrap'>('keep');
  const doc = docStore.doc;
  const surfaces = doc.nodes.filter((n) => n.type === 'surface');
  const activeId = activeSurfaceId();
  const active = surfaces.find((s) => s.id === activeId);
  const scene = currentScene();
  // depth compensation uses the render camera (spec), the work camera when that view is active
  const cam = v3.activePane === 'work' && v3.layout !== 'render' ? workCamera() : sceneCamera(scene);
  const depth = active ? nodeDepth(active.id, cam) : 0;
  const strokeIds = selection.filter((id) => doc.strokes.some((s) => s.id === id));
  const snap = (d: number) => (v3.depthSnap > 0 ? Math.max(v3.depthSnap, Math.round(d / v3.depthSnap) * v3.depthSnap) : d);
  const onDepth = (v: number, phase: 'start' | 'change' | 'end' | 'commit') => {
    if (!active) return;
    if (phase === 'start') docStore.beginGesture('Move in depth');
    if (phase !== 'end') depthMove(active.id, snap(v), cam, v3.depthCompensate, phase !== 'commit');
    if (phase === 'end') docStore.endGesture();
  };
  const snapTargets = surfaces.filter((s) => s.id !== activeId);

  return (
    <div className="pd-props">
      <div className="pd-group">Active surface</div>
      <Row label="Draw on">
        <select className="pd-select" value={activeId ?? ''} onChange={(e) => useView3d.setState({ activeSurfaceId: (e.target.value || null) as Id | null })}>
          {surfaces.map((s) => <option key={s.id} value={s.id}>{s.name} ({String(s.shape ?? 'plane')})</option>)}
        </select>
      </Row>
      <div className="pd-buttons">
        <button className="pd-btn pd-small" onClick={() => createSurfaceInView('plane')}>+ Plane</button>
        <button className="pd-btn pd-small" onClick={() => createSurfaceInView('sphere')}>+ Sphere</button>
        <button className="pd-btn pd-small" onClick={() => createSurfaceInView('cylinder')}>+ Cylinder</button>
        {active ? <button className="pd-btn pd-small" onClick={() => useEditor.getState().setSelection([active.id])}>Select</button> : null}
      </div>

      <div className="pd-group">Page</div>
      <Row label="Mode">
        <select className="pd-select" value={v3.followMode} onChange={(e) => useView3d.setState({ followMode: e.target.value as 'follow' | 'fixed' })}>
          <option value="fixed">Fixed (surface stays put)</option>
          <option value="follow">Follow View (new page per view)</option>
        </select>
      </Row>
      {v3.followMode === 'follow' ? (
        <>
          <Row label="New page depth">
            <NumberField value={v3.followDepth ?? 0} min={0} step={10} onChange={(v) => useView3d.setState({ followDepth: v > 0 ? v : null })} title="0 = through the pivot" />
          </Row>
          <Row label="Pivot">
            <select className="pd-select" value={v3.followPivot} onChange={(e) => useView3d.setState({ followPivot: e.target.value as 'origin' | 'lastStroke' })}>
              <option value="origin">Scene origin</option>
              <option value="lastStroke">Last stroke</option>
            </select>
          </Row>
        </>
      ) : null}
      {active ? (
        <>
          <Row label="Depth">
            <NumberField value={depth} min={1} step={v3.depthSnap > 0 ? v3.depthSnap : 1} precision={1} onChange={onDepth} />
          </Row>
          <Row label="">
            <input
              type="range" min={Math.max(1, depth * 0.2)} max={Math.max(10, depth * 3)} step={1} value={depth} style={{ width: '100%' }}
              onPointerDown={() => docStore.beginGesture('Move in depth')}
              onPointerUp={() => docStore.endGesture()}
              onChange={(e) => active && depthMove(active.id, snap(Number(e.target.value)), cam, v3.depthCompensate, true)}
            />
          </Row>
          <Row label="Keep size">
            <label className="pd-muted">
              <input type="checkbox" checked={v3.depthCompensate} onChange={(e) => useView3d.setState({ depthCompensate: e.target.checked })} /> scale with distance (same on screen)
            </label>
          </Row>
          <Row label="Depth snap">
            <NumberField value={v3.depthSnap} min={0} step={10} onChange={(v) => useView3d.setState({ depthSnap: v })} />
          </Row>
          {snapTargets.length ? (
            <Row label="Snap to">
              <select className="pd-select" value="" onChange={(e) => e.target.value && depthMove(active.id, nodeDepth(e.target.value, cam), cam, v3.depthCompensate)}>
                <option value="">surface depth…</option>
                {snapTargets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Row>
          ) : null}
          <PropertyList target={active.id} owner="node:surface" />
          <Row label="Change type">
            <div className="pd-buttons">
              <select className="pd-select pd-small" value={wrap} onChange={(e) => setWrap(e.target.value as 'keep' | 'wrap')}>
                <option value="keep">keep strokes in place</option>
                <option value="wrap">wrap strokes</option>
              </select>
            </div>
          </Row>
          <div className="pd-buttons">
            {(['plane', 'sphere', 'cylinder'] as const).filter((s) => s !== (active.shape ?? 'plane')).map((s) => (
              <button key={s} className="pd-btn pd-small" onClick={() => changeSurfaceType(active.id, s, wrap)}>→ {s}</button>
            ))}
          </div>
        </>
      ) : null}

      <div className="pd-group">Brush on surfaces</div>
      <Row label="Width">
        <select className="pd-select" value={v3.widthMode} onChange={(e) => useView3d.setState({ widthMode: e.target.value as 'screen' | 'world' })}>
          <option value="screen">Screen (same look at any depth)</option>
          <option value="world">World (fixed units)</option>
        </select>
      </Row>
      <Row label="Layer order">
        <select
          className="pd-select"
          value={String(doc.layers.find((l) => l.id === activeLayerId())?.depthSort ?? 'order')}
          onChange={(e) => { const id = activeLayerId(); if (id) editProperty(id, 'depthSort', e.target.value, 'commit', 'Layer draw order'); }}
          title="Active layer: draw in stroke order, or sort strokes back to front by depth (no depth buffer)"
        >
          <option value="order">Stroke order</option>
          <option value="depth">Sort by depth</option>
        </select>
      </Row>
      <Row label="Guides">
        <NumberField value={v3.guideOpacity} min={0} max={1} step={0.05} onChange={(v) => useView3d.setState({ guideOpacity: v })} />
      </Row>

      <div className="pd-group">Selected strokes ({strokeIds.length})</div>
      <div className="pd-buttons">
        <button className="pd-btn pd-small" disabled={!strokeIds.length || !activeId} onClick={() => activeId && moveStrokesToSurface(strokeIds, activeId)} title="Re-parent, keep exactly in place">Move to active</button>
        <button className="pd-btn pd-small" disabled={!strokeIds.length || !activeId} onClick={() => activeId && projectStrokesOntoSurface(strokeIds, activeId, 'normal')}>Project (normal)</button>
        <button className="pd-btn pd-small" disabled={!strokeIds.length || !activeId} onClick={() => activeId && projectStrokesOntoSurface(strokeIds, activeId, 'view', cam)}>Project (view)</button>
      </div>
    </div>
  );
}

registerPanel({ id: 'space', title: 'Space', area: 'right', order: 36, component: SpacePanel });
