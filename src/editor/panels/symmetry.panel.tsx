/**
 * Symmetry panel (spec "symmetry"): live symmetry toggle + stack for new strokes, the selected
 * strokes'/groups' stacks (reorder, on/off, settings, variation), copy count with the 4,096 warning,
 * Symmetrize (source side, weld), Make real, Remove, New frame.
 */
import { clone, type Id, type Stroke } from '../../core';
import { MAX_SYMMETRY_COPIES, copyCount, type SymmetryEffect } from '../../engine/modifiers/symmetry.mod';
import { Btn, Check, Num, Row, Select } from '../edit/ui';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { makeReal, newFrame, removeSymmetry, selectedGroupIds, selectedStrokeIds, setStack, symmetrize, totalCopies } from '../symmetry/commands';
import { useSymmetryUi } from '../symmetry/state';
import { registerPanel } from './registry';

function EffectEditor(p: { e: SymmetryEffect; onChange(e: SymmetryEffect): void; onRemove?(): void; onMove?(d: -1 | 1): void }) {
  const e = p.e;
  const frames = docStore.doc.nodes.filter((n) => n.type === 'symmetryFrame' || n.type === 'group' || n.type === 'surface');
  const set = (patch: Partial<SymmetryEffect>) => p.onChange({ ...e, ...patch });
  const axis = Array.isArray(e.axis) ? 'custom' : (e.axis ?? 'z');
  return (
    <div style={{ borderTop: '1px solid var(--pd-border)', padding: '4px 0' }}>
      <div className="pd-buttons" style={{ alignItems: 'center' }}>
        <Check value={e.enabled !== false} label="" title="On / off" onChange={(v) => set({ enabled: v })} />
        <Select value={e.type} options={[['mirror', 'Mirror'], ['radial', 'Radial']]} onChange={(t) => set({ type: t })} />
        <span className="pd-muted">x{copyCount([{ ...e, enabled: true }])}</span>
        <span style={{ flex: 1 }} />
        {p.onMove ? <Btn title="Move up" onClick={() => p.onMove!(-1)}>↑</Btn> : null}
        {p.onMove ? <Btn title="Move down" onClick={() => p.onMove!(1)}>↓</Btn> : null}
        {p.onRemove ? <Btn title="Remove effect" onClick={p.onRemove}>✕</Btn> : null}
      </div>
      {e.type === 'mirror' ? (
        <Row label="Across">
          <Select
            value={e.across ?? 'x'}
            options={[['x', 'X (left/right)'], ['y', 'Y (top/bottom)'], ['xy', 'X and Y'], ['z', 'Z (depth)'], ['plane', 'Plane']]}
            onChange={(v) => set({ across: v, plane: v === 'plane' ? e.plane ?? { normal: [1, 0, 0] } : e.plane })}
          />
        </Row>
      ) : (
        <>
          <Row label="Count">
            <Num value={e.count ?? 6} min={1} max={128} step={0.1} title="Fractional counts fade the last copy in (keyable)" onChange={(v) => set({ count: Math.round(v * 1000) / 1000 })} />
          </Row>
          <Row label="Axis">
            <Select
              value={axis as 'z' | 'x' | 'y' | 'custom'}
              options={[['z', 'Z (on the page)'], ['x', 'X'], ['y', 'Y'], ['custom', 'Custom']]}
              onChange={(v) => set({ axis: v === 'custom' ? [0, 0, 1] : v })}
            />
          </Row>
          <Row label="Arc">
            <Num value={e.arc ?? 360} min={1} max={360} unit="°" onChange={(v) => set({ arc: v })} />
          </Row>
          <Row label="">
            <Check value={!!e.mirrorEach} label="Mirror each" onChange={(v) => set({ mirrorEach: v })} />
          </Row>
        </>
      )}
      {(e.type === 'mirror' && e.across === 'plane') || Array.isArray(e.axis) ? (
        <Row label={e.type === 'mirror' ? 'Normal' : 'Direction'}>
          <span className="pd-buttons">
            {[0, 1, 2].map((k) => {
              const v = (e.type === 'mirror' ? e.plane?.normal : (e.axis as number[])) ?? [1, 0, 0];
              return (
                <Num
                  key={k}
                  value={v[k] ?? 0}
                  step={0.05}
                  onChange={(x) => {
                    const n = [...v] as [number, number, number];
                    n[k] = x;
                    set(e.type === 'mirror' ? { plane: { normal: n } } : { axis: n });
                  }}
                />
              );
            })}
          </span>
        </Row>
      ) : null}
      <Row label="Frame">
        <Select
          value={(e.frame ?? '') as string}
          options={[['', 'Surface centre'], ...frames.map((n) => [n.id, n.name] as [string, string])]}
          onChange={(v) => set({ frame: v || undefined })}
        />
      </Row>
      <Row label="Variation" title="Per-copy variation">
        <Check value={!!e.variation?.seed} label="Seed" onChange={(v) => set({ variation: { ...e.variation, seed: v } })} />
      </Row>
      <Row label="Hue shift">
        <Num value={e.variation?.hueShift ?? 0} unit="°" onChange={(v) => set({ variation: { ...e.variation, hueShift: v } })} />
      </Row>
      <Row label="Draw-on delay" title="Each copy draws on this many frames after the previous one (needs Animate On / draw-on keys)">
        <Num value={e.variation?.delay ?? 0} min={0} unit="fr" onChange={(v) => set({ variation: { ...e.variation, delay: v } })} />
      </Row>
      <Row label="Forces" title="Before: forces act on the original and the result is mirrored (stays symmetrical). After: each copy responds to forces where it sits.">
        <Select value={e.forces ?? 'before'} options={[['before', 'Before symmetry'], ['after', 'After symmetry']]} onChange={(v) => set({ forces: v })} />
      </Row>
    </div>
  );
}

function StackEditor(p: { stack: SymmetryEffect[]; onChange(s: SymmetryEffect[]): void }) {
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= p.stack.length) return;
    const s = [...p.stack];
    [s[i], s[j]] = [s[j], s[i]];
    p.onChange(s);
  };
  return (
    <div>
      {p.stack.map((e, i) => (
        <EffectEditor
          key={i}
          e={e}
          onChange={(n) => p.onChange(p.stack.map((x, k) => (k === i ? n : x)))}
          onRemove={() => p.onChange(p.stack.filter((_, k) => k !== i))}
          onMove={(d) => move(i, d)}
        />
      ))}
      <div className="pd-buttons" style={{ marginTop: 4 }}>
        <Btn onClick={() => p.onChange([...p.stack, { type: 'mirror', across: 'x' }])}>+ Mirror</Btn>
        <Btn onClick={() => p.onChange([...p.stack, { type: 'radial', count: 6 }])}>+ Radial</Btn>
      </div>
    </div>
  );
}

function CountLine({ n }: { n: number }) {
  return (
    <p className={n > MAX_SYMMETRY_COPIES ? '' : 'pd-muted'} style={n > MAX_SYMMETRY_COPIES ? { color: '#e0533d' } : undefined}>
      {n.toLocaleString()} instances{n > MAX_SYMMETRY_COPIES ? ` - over the ${MAX_SYMMETRY_COPIES.toLocaleString()} limit, extra copies are dropped` : ''}
    </p>
  );
}

function SymmetryPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.selection);
  const ui = useSymmetryUi();
  const strokes = selectedStrokeIds().map((id) => docStore.doc.strokes.find((s) => s.id === id)).filter((s): s is Stroke => !!s);
  const groups = selectedGroupIds();
  const target: Id | undefined = strokes.length === 1 && !groups.length ? strokes[0].id : groups.length === 1 && !strokes.length ? groups[0] : undefined;
  const targetObj = target ? ((docStore.doc.strokes.find((s) => s.id === target) ?? docStore.doc.nodes.find((n) => n.id === target)) as { symmetry?: SymmetryEffect[] }) : undefined;
  const total = strokes.reduce((a, s) => a + totalCopies(s), 0);
  const sym = ui.symmetrize;
  return (
    <div>
      <div className="pd-group">Live symmetry</div>
      <Row label="">
        <Check value={ui.live} label="Symmetry on for new strokes" onChange={(v) => ui.set({ live: v })} />
      </Row>
      {ui.live ? (
        <>
          <StackEditor stack={ui.stack} onChange={(s) => ui.set({ stack: s })} />
          <CountLine n={copyCount(ui.stack)} />
        </>
      ) : null}

      <div className="pd-group">Selection</div>
      {!strokes.length && !groups.length ? <p className="pd-muted">Select strokes or groups.</p> : null}
      {strokes.length ? <CountLine n={total} /> : null}
      {target && targetObj ? (
        <StackEditor stack={targetObj.symmetry ?? []} onChange={(s) => setStack(target, clone(s))} />
      ) : strokes.length + groups.length > 1 ? (
        <p className="pd-muted">Several objects selected: edit stacks one at a time, or Symmetrize to add an effect to all.</p>
      ) : null}

      <div className="pd-group">Symmetrize</div>
      <EffectEditor e={sym.effect} onChange={(e) => ui.set({ symmetrize: { ...sym, effect: e } })} />
      {sym.effect.type === 'mirror' ? (
        <>
          <Row label="Source side">
            <Select
              value={sym.options.side}
              options={[['all', 'Keep everything'], ['positive', 'Positive side'], ['negative', 'Negative side']]}
              onChange={(v) => ui.set({ symmetrize: { ...sym, options: { ...sym.options, side: v } } })}
            />
          </Row>
          <Row label="Weld at axis">
            <Check value={sym.options.weld} label="" onChange={(v) => ui.set({ symmetrize: { ...sym, options: { ...sym.options, weld: v } } })} />
            <Select
              value={sym.options.join}
              options={[['smooth', 'Smooth join'], ['sharp', 'Sharp join']]}
              onChange={(v) => ui.set({ symmetrize: { ...sym, options: { ...sym.options, join: v } } })}
            />
          </Row>
          <Row label="Weld distance">
            <Num value={sym.options.weldTolerance} min={0} unit="u" onChange={(v) => ui.set({ symmetrize: { ...sym, options: { ...sym.options, weldTolerance: v } } })} />
          </Row>
        </>
      ) : (
        <Row label="Wedge" title="Keep only the part of each stroke inside one wedge (centred on the frame's up direction) before repeating it">
          <Check value={!!sym.options.wedge} label="One wedge only" onChange={(v) => ui.set({ symmetrize: { ...sym, options: { ...sym.options, wedge: v } } })} />
        </Row>
      )}
      <div className="pd-buttons" style={{ flexWrap: 'wrap', marginTop: 6 }}>
        <Btn disabled={!strokes.length && !groups.length} onClick={() => symmetrize(clone(sym.effect), sym.options)}>Symmetrize</Btn>
        <Btn disabled={!strokes.some((s) => (s.symmetry as unknown[] | undefined)?.length)} onClick={makeReal}>Make real</Btn>
        <Btn disabled={!strokes.length && !groups.length} onClick={removeSymmetry}>Remove</Btn>
        <Btn
          title="Add a symmetry frame node at the surface centre and select it (move it with the W/E/R tools)"
          onClick={() => {
            const id = newFrame();
            ui.set({ symmetrize: { ...sym, effect: { ...sym.effect, frame: id } } });
            useEditor.getState().setSelection([id]);
          }}
        >
          New frame
        </Btn>
      </div>
      <p className="pd-muted">Clicking a copy selects its original. Group stacks apply after a stroke's own.</p>
    </div>
  );
}

registerPanel({ id: 'symmetry', title: 'Symmetry', area: 'right', order: 45, component: SymmetryPanel, workspaces: ['draw', 'edit'] });
