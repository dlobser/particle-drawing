/**
 * Quality panel (spec "particles": accumulation passes, level of detail, baking to an image):
 * project accumulation and viewport settings, the active layer's render switches, bakes with their
 * state (valid / stale = drawn live until re-rendered), and live frame statistics.
 */
import { useEffect, useState } from 'react';
import { SETTINGS_ID } from '../../core';
import { readBakes, type BakeKind, type BakeScope } from '../../engine/bakeimage/records';
import { bake, bakeMore, rebake, unbake } from '../bake/bakeCommands';
import { useEditor } from '../state/editorStore';
import { activeLayerId, docStore, getEngine } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';
import { simpleModeOn } from '../simple/simpleMode';

const SCOPES: { value: BakeScope; label: string }[] = [
  { value: 'selection', label: 'Selection' },
  { value: 'group', label: 'Group of selection' },
  { value: 'drawing', label: 'Drawing (current frame)' },
  { value: 'layer', label: 'Layer' },
  { value: 'below', label: 'Everything below (and this layer)' },
];

function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

function QualityPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.activeLayerId);
  useTick(500);
  const [scope, setScope] = useState<BakeScope>('drawing');
  const [kind, setKind] = useState<BakeKind>('view');
  const [res, setRes] = useState(1);
  const [range, setRange] = useState(false);
  const [msg, setMsg] = useState('');
  const doc = docStore.doc;
  const layerId = activeLayerId();
  const engine = getEngine();
  const st = engine?.stats;
  const states = new Map((engine?.bakeStatus() ?? []).map((b) => [b.id, b]));
  const bakes = readBakes(doc);
  const autos = (engine?.bakeStatus() ?? []).filter((b) => b.auto);

  return (
    <div className="pd-props">
      <div className="pd-group">Frame</div>
      <p className="pd-muted">
        {st
          ? `${st.dots.toLocaleString()} dots x ${st.passes ?? 1} pass${(st.passes ?? 1) > 1 ? 'es' : ''} · fill ${(st.overdraw ?? 0).toFixed(1)}x screen · CPU ${st.cpuMs.toFixed(1)} ms · GPU ${(st.gpuMs ?? 0).toFixed(1)} ms${(st.lod ?? 1) < 1 ? ` · fast: ${Math.round((st.lod ?? 1) * 100)}% of dots` : ''}${st.bakedStrokes ? ` · ${st.bakedStrokes} strokes from bakes` : ''}`
          : 'No renderer.'}
      </p>
      {engine ? <p className="pd-muted">Accumulates in {engine.features.float32Blendable ? 'RGBA32F (additive)' : 'RGBA16F (running average)'}.</p> : null}

      {simpleModeOn() ? null : (
        <>
          <div className="pd-group">Accumulation passes</div>
          <PropertyList target={SETTINGS_ID} owner="settings" groups={['Accumulation']} />
          <p className="pd-muted">Final renders use the passes; the viewport accumulates only with Progressive viewport on.</p>
        </>
      )}

      <div className="pd-group">Viewport and output</div>
      <PropertyList target={SETTINGS_ID} owner="settings" groups={['Viewport', 'Output', 'Bake']} />

      {layerId ? (
        <>
          <div className="pd-group">Active layer</div>
          <PropertyList target={layerId} owner="layer" groups={['Render']} />
        </>
      ) : null}

      <div className="pd-group">Bake to image</div>
      <div className="pd-row">
        <label className="pd-label">Scope</label>
        <div className="pd-value">
          <select className="pd-select" value={scope} onChange={(e) => setScope(e.target.value as BakeScope)}>
            {SCOPES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pd-row">
        <label className="pd-label">Kind</label>
        <div className="pd-value">
          <select className="pd-select" value={kind} onChange={(e) => setKind(e.target.value as BakeKind)}>
            <option value="view">View (through the camera)</option>
            <option value="surface">Surface (card on the plane)</option>
          </select>
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pd-row">
        <label className="pd-label">{kind === 'view' ? 'Resolution (x project)' : 'Texels per unit'}</label>
        <div className="pd-value">
          <input className="pd-text" type="number" min={kind === 'view' ? 0.25 : 0.05} max={kind === 'view' ? 4 : 16} step={kind === 'view' ? 0.25 : 0.25} value={res} onChange={(e) => setRes(Math.max(0.05, Number(e.target.value) || 1))} />
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pd-row">
        <label className="pd-label">Frames</label>
        <div className="pd-value">
          <label>
            <input type="checkbox" checked={range} onChange={(e) => setRange(e.target.checked)} /> Frame range (in/out or whole project)
          </label>
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap', marginTop: 4 }}>
        <button className="pd-btn" onClick={() => setMsg(`${bake({ scope, kind, resolution: res, range })} bake(s) added`)}>
          Bake
        </button>
        <button className="pd-btn" disabled={!bakes.length} onClick={() => setMsg(`${unbake()} bake(s) removed`)}>
          Unbake all
        </button>
        <button className="pd-btn" disabled={!bakes.length} onClick={() => rebake()}>
          Re-render all
        </button>
      </div>
      {msg ? <p className="pd-muted">{msg}</p> : null}
      {bakes.map((b) => {
        const s = states.get(b.id);
        return (
          <div key={b.id} className="pd-row" title={`${b.strokes.length} strokes, frames ${b.frames[0]}-${b.frames[1]}`}>
            <label className="pd-label">
              {b.name ?? b.id} {s?.state === 'stale' ? '(stale)' : s?.state === 'valid' ? '' : '(not shown)'}
            </label>
            <div className="pd-value pd-buttons">
              <button className="pd-btn pd-small" title="Fold strokes drawn since into this bake" onClick={() => setMsg(`${bakeMore(b.id)} stroke(s) added`)}>
                More
              </button>
              <button className="pd-btn pd-small" onClick={() => rebake([b.id])}>
                Re-render
              </button>
              <button className="pd-btn pd-small" onClick={() => unbake([b.id])}>
                Unbake
              </button>
            </div>
            <span className="pd-key-spacer" />
          </div>
        );
      })}
      {autos.map((a) => (
        <p key={a.id} className="pd-muted">
          {a.name}: {a.strokes} strokes, {a.state}
        </p>
      ))}
      <p className="pd-muted">Baked strokes stay editable and pickable; editing one marks its bake stale until it re-renders (automatically when the view is idle).</p>
    </div>
  );
}

registerPanel({ id: 'quality', title: 'Quality', area: 'right', order: 26, component: QualityPanel });
