/**
 * Mesh panel: import a model, pick which mesh surface to edit, display mode / colour / blocker / file
 * renders, stroke offset, silhouette behaviour (brush setting), imported animation (clip, start frame,
 * speed, loop; keyable), rebind strokes, stats (triangles, BVH build time) and load errors.
 */
import type { Id, SceneNode } from '../../core';
import { isMeshNode, meshLoadError, meshLoading, meshStats, retryMesh, syncMeshes } from '../../engine/scene/mesh/store';
import { useEditor } from '../state/editorStore';
import { activeSurfaceId, docStore, requestRender } from '../state/session';
import { editProperty } from '../state/edit';
import { useView3d } from '../viewport3d/view3dStore';
import { PropertyList } from '../widgets/PropertyList';
import { pickAndImportModel } from './importModel';
import { SILHOUETTE_OPTIONS, useMeshPrefs } from './meshPrefs';
import { rebindStrokes } from './rebind';
import { installMeshSession } from './meshSession';

installMeshSession();

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pd-row">
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

/** The mesh the panel edits: a selected mesh node, else the active surface if it is a mesh, else the first mesh. */
export function panelMesh(): (SceneNode & { id: Id }) | undefined {
  const doc = docStore.doc;
  const meshes = doc.nodes.filter((n) => isMeshNode(n));
  const sel = useEditor.getState().selection;
  return meshes.find((n) => sel.includes(n.id)) ?? meshes.find((n) => n.id === activeSurfaceId()) ?? meshes[0];
}

export function MeshPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.selection);
  const frame = useEditor((s) => s.frame);
  const prefs = useMeshPrefs();
  useView3d((s) => s.activeSurfaceId);
  const doc = docStore.doc;
  const meshes = doc.nodes.filter((n) => isMeshNode(n));
  const node = panelMesh();
  const stats = node ? meshStats(node) : null;
  const err = node ? meshLoadError(node) : undefined;
  const loading = node ? meshLoading(node) : false;
  const selStrokes = useEditor.getState().selection.filter((id) => doc.strokes.some((s) => s.id === id && s.surface === node?.id));
  const onMesh = node ? doc.strokes.filter((s) => s.surface === node.id).length : 0;
  const clipNames = stats?.clips ?? [];
  const anim = (node?.meshAnim ?? {}) as { clip?: number };
  const clip = anim.clip ?? (clipNames.length ? 0 : -1);

  return (
    <div className="pd-props">
      <div className="pd-buttons">
        <button className="pd-btn pd-small" title="glTF / GLB / OBJ (FBX: convert to glTF first). Or drop a file on the viewport." onClick={pickAndImportModel}>Import model…</button>
      </div>
      {!meshes.length ? <p className="pd-muted">No models yet. Import a .glb / .gltf / .obj, or drop one onto the viewport, then draw on it.</p> : null}
      {meshes.length > 1 ? (
        <Row label="Mesh">
          <select className="pd-select" value={node?.id ?? ''} onChange={(e) => useEditor.getState().setSelection([e.target.value])}>
            {meshes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Row>
      ) : null}
      {node ? (
        <>
          <div className="pd-group">{node.name}</div>
          <div className="pd-buttons">
            <button className="pd-btn pd-small" disabled={activeSurfaceId() === node.id} onClick={() => useView3d.setState({ activeSurfaceId: node.id })}>
              {activeSurfaceId() === node.id ? 'Active surface' : 'Draw on it'}
            </button>
            <button className="pd-btn pd-small" onClick={() => useEditor.getState().setSelection([node.id])}>Select</button>
          </div>
          {loading ? <p className="pd-muted">Loading and building the BVH…</p> : null}
          {err ? (
            <p className="pd-muted" style={{ color: '#e88' }}>
              {err}{' '}
              <button className="pd-btn pd-small" onClick={() => { retryMesh(node); void syncMeshes(docStore.doc); }}>Retry</button>
            </p>
          ) : null}
          <PropertyList target={node.id} owner="meshSurface" />
          {clipNames.length ? (
            <Row label="Clip">
              <select className="pd-select" value={clip} onChange={(e) => editProperty(node.id, 'meshAnim.clip', Number(e.target.value), 'commit')}>
                <option value={-1}>Rest pose (no animation)</option>
                {clipNames.map((c, i) => <option key={i} value={i}>{c}</option>)}
              </select>
            </Row>
          ) : null}
          <div className="pd-group">Pen on the model</div>
          <Row label="Slides off">
            <select className="pd-select" value={prefs.silhouette} title="Brush setting: what the stroke does when the pen leaves the model" onChange={(e) => { prefs.set({ silhouette: e.target.value as typeof prefs.silhouette }); requestRender(); }}>
              {SILHOUETTE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Row>
          <div className="pd-buttons">
            <button
              className="pd-btn pd-small"
              disabled={!selStrokes.length}
              title="Take the selected strokes on this mesh as they sit at the current frame and bind them to the mesh there (after Move To Surface / Project Onto Surface on an animated model)"
              onClick={() => rebindStrokes(node.id, selStrokes, frame)}
            >
              Rebind selected strokes ({selStrokes.length})
            </button>
          </div>
          <div className="pd-group">Stats</div>
          {stats ? (
            <div className="pd-muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
              {stats.triangles.toLocaleString()} triangles, {stats.vertices.toLocaleString()} vertices, {stats.nodes} nodes<br />
              BVH build {stats.bvhMs.toFixed(0)} ms (worker), parse {stats.parseMs.toFixed(0)} ms<br />
              {stats.skins ? `${stats.skins} skin(s), ` : ''}{stats.morphs ? `${stats.morphs} morph target(s), ` : ''}{clipNames.length} clip(s){stats.texture ? ', base colour texture' : ''}<br />
              {onMesh} stroke(s) on this mesh
              {stats.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
