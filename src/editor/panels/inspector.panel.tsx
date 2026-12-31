/** Inspector: registry-driven properties of the selection (one object, or the shared properties of several), otherwise project settings and the camera. */
import { findClip, layerClips, SETTINGS_ID, type Id, type PDDocument } from '../../core';
import { ClipInspector } from '../comps/ClipInspector';
import { MultiPropertyList } from '../widgets/MultiPropertyList';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';

export interface MultiGroup {
  key: string;
  title: string;
  ids: Id[];
  owners: string[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Group a multi-selection by object type: strokes, then nodes by node type. Unknown ids are skipped. */
export function multiGroups(doc: PDDocument, selection: readonly Id[]): MultiGroup[] {
  const strokes = new Set(doc.strokes.map((s) => s.id));
  const nodeType = new Map(doc.nodes.map((n) => [n.id, n.type]));
  const clips = new Set(doc.layers.flatMap((l) => layerClips(l).map((c) => c.id)));
  const out = new Map<string, MultiGroup>();
  for (const id of selection) {
    let key: string;
    let title: (n: number) => string;
    let owners: string[];
    if (strokes.has(id)) {
      key = 'stroke';
      title = (n) => plural(n, 'stroke');
      owners = ['stroke'];
    } else if (nodeType.has(id)) {
      const t = nodeType.get(id)!;
      key = `node:${t}`;
      title = (n) => plural(n, `${t} node`);
      owners = ['node', `node:${t}`];
    } else if (clips.has(id)) {
      // comp clips (core/comps): their shared placement, opacity and time properties
      key = 'clip';
      title = (n) => plural(n, 'clip');
      owners = ['clip'];
    } else continue;
    const g = out.get(key) ?? { key, title: '', ids: [], owners };
    g.ids.push(id);
    g.title = title(g.ids.length);
    out.set(key, g);
  }
  return [...out.values()];
}

function InspectorPanel() {
  useEditor((s) => s.revision);
  const selection = useEditor((s) => s.selection);
  const doc = docStore.doc;
  if (selection.length === 1) {
    const s = doc.strokes.find((x) => x.id === selection[0]);
    if (s) {
      return (
        <div>
          <div className="pd-group">Stroke {s.id}</div>
          <PropertyList target={s.id} owner="stroke" />
          <p className="pd-muted">
            {s.curve.count} anchors, {s.raw?.count ?? 0} raw samples, channels: {Object.keys(s.channels).join(', ') || 'none'}
          </p>
        </div>
      );
    }
  }
  if (selection.length === 1 && findClip(doc, selection[0])) return <ClipInspector id={selection[0]} />;
  if (selection.length === 1) {
    const n = doc.nodes.find((x) => x.id === selection[0]);
    if (n) {
      return (
        <div>
          <div className="pd-group">{n.name || n.type} ({n.type})</div>
          <PropertyList target={n.id} owner="node" />
          <PropertyList target={n.id} owner={`node:${n.type}`} />
          {n.type === 'group' ? <p className="pd-muted">Key Group reveal Head 0 to 1 to draw every stroke of the group on in sequence.</p> : null}
        </div>
      );
    }
  }
  if (selection.length > 1) {
    const groups = multiGroups(doc, selection);
    if (groups.length) {
      return (
        <div>
          <div className="pd-group">{selection.length} selected</div>
          <p className="pd-muted">Properties shared by the selection. A dash or (mixed) means values differ; editing sets all of them (one undo step).</p>
          {groups.map((g) => (
            <div key={g.key}>
              <div className="pd-group">{g.title}</div>
              {g.owners.map((o) => (
                <MultiPropertyList key={o} targets={g.ids} owner={o} />
              ))}
            </div>
          ))}
        </div>
      );
    }
  }
  const cam = doc.nodes.find((n) => n.type === 'camera');
  return (
    <div>
      {selection.length > 1 ? <p className="pd-muted">{selection.length} objects selected.</p> : null}
      <PropertyList target={SETTINGS_ID} owner="settings" />
      {cam ? (
        <>
          <div className="pd-group">{cam.name}</div>
          <PropertyList target={cam.id} owner="node:camera" />
          <PropertyList target={cam.id} owner="node" groups={['Transform']} />
        </>
      ) : null}
    </div>
  );
}

registerPanel({ id: 'inspector', title: 'Inspector', area: 'right', order: 30, component: InspectorPanel });
