/**
 * Echo panel (spec "echo" > Echo copies): echo settings on the selected stroke, group or surface
 * (or the active layer), every number keyable; total copies with the 256 warning; Bake to strokes.
 */
import { useState } from 'react';
import { type Id } from '../../core';
import { copyCountOf, echoStack, MAX_ECHO_COPIES } from '../../engine/modifiers/echo.mod';
import { Btn, Row, Select } from '../edit/ui';
import { bakeEchoesToStrokes, setEcho } from '../forces/commands';
import { useEditor } from '../state/editorStore';
import { activeLayerId, docStore } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';

function EchoPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.frame);
  const selection = useEditor((s) => s.selection);
  const [pick, setPick] = useState('');
  const d = docStore.doc;
  const strokes = selection.filter((id) => d.strokes.some((s) => s.id === id));
  const node = d.nodes.find((n) => selection.includes(n.id) && (n.type === 'group' || n.type === 'surface'));
  const layerId = activeLayerId();
  const options: [string, string][] = [];
  if (strokes.length === 1) options.push([strokes[0], 'Selected stroke']);
  if (node) options.push([node.id, `${node.type === 'group' ? 'Group' : 'Surface'}: ${node.name}`]);
  if (layerId) options.push([layerId, `Layer: ${d.layers.find((l) => l.id === layerId)?.name ?? ''}`]);
  const target: Id | undefined = options.find((o) => o[0] === pick)?.[0] ?? options[0]?.[0];
  if (!target) return <p className="pd-muted">Select a stroke, group or surface.</p>;
  const obj = (d.strokes.find((s) => s.id === target) ?? d.nodes.find((n) => n.id === target) ?? d.layers.find((l) => l.id === target)) as Record<string, unknown>;
  const owner = d.strokes.some((s) => s.id === target) ? 'stroke' : d.layers.some((l) => l.id === target) ? 'layer' : `node:${(obj as { type?: string }).type}`;
  const has = !!obj.echo && typeof obj.echo === 'object';
  const scene = currentScene();
  const nodes = (id: Id) => scene.nodes.get(id);
  const counts = strokes.map((id) => {
    const es = scene.strokes.find((s) => s.stroke.id === id);
    if (!es) return 0;
    const stack = echoStack(es.stroke, es.layer, nodes);
    return stack.length ? copyCountOf(stack) : 0;
  });
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <div>
      <Row label="Echo on">
        <Select value={target} options={options} onChange={setPick} />
      </Row>
      {!has ? (
        <div className="pd-buttons"><Btn onClick={() => setEcho(target, true)}>Add echo</Btn></div>
      ) : (
        <>
          <PropertyList target={target} owner={owner} groups={['Echo']} />
          <div className="pd-buttons">
            <Btn onClick={() => setEcho(target, false)}>Remove echo</Btn>
            <Btn disabled={!strokes.length} title="Turn the copies at this frame into real strokes" onClick={() => bakeEchoesToStrokes(strokes)}>Bake to strokes</Btn>
          </div>
        </>
      )}
      {strokes.length ? (
        <p className={total > MAX_ECHO_COPIES ? '' : 'pd-muted'} style={total > MAX_ECHO_COPIES ? { color: '#e0533d' } : undefined}>
          {total} copies on the selection{counts.some((c) => c > MAX_ECHO_COPIES) ? ` - over the ${MAX_ECHO_COPIES} per stroke limit, extra copies are dropped` : ''}
        </p>
      ) : null}
    </div>
  );
}

registerPanel({ dynamic: 'echo', id: 'echo', title: 'Echo', area: 'right', order: 72, component: EchoPanel, workspaces: ['draw', 'edit', 'animate'] });
