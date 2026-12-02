/**
 * Forge panel (spec "forge"): live link switch and the list of exposed parameters (pins on the
 * Forge node). Properties are exposed from the key button's right-click menu ("Expose to Forge…").
 * Setup and install: docs/FORGE_LINK.md.
 */
import { exposedList } from '../../core/exposed';
import { objectName, propertyName } from '../../core/drivers';
import { editExposed, unexposeProperty } from '../forge/exposeOps';
import { restoreForgeLink, setForgeLink, useForgeLink } from '../forge/liveLink';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerPanel } from './registry';

restoreForgeLink();

function num(v: string): number | undefined {
  const x = parseFloat(v);
  return Number.isFinite(x) ? x : undefined;
}

function ForgePanel() {
  useEditor((s) => s.revision);
  const link = useForgeLink();
  const doc = docStore.doc;
  const list = exposedList(doc);
  return (
    <div className="pd-props">
      <div className="pd-group">Live link</div>
      <label title="Send document changes to Forge nodes in other tabs of this origin (BroadcastChannel 'particle-drawing')">
        <input type="checkbox" checked={link.on} onChange={(e) => setForgeLink(e.target.checked)} /> Send edits to Forge
      </label>
      <p className="pd-muted">
        {link.on ? `On: ${link.sent} message${link.sent === 1 ? '' : 's'} sent, ${link.hellos} node request${link.hellos === 1 ? '' : 's'}.` : 'Off.'}{' '}
        Forge must run on the same origin as this editor (see docs/FORGE_LINK.md); otherwise save the project and use the node's Reload / watch file.
      </p>
      <div className="pd-group">Exposed parameters</div>
      {list.length ? null : <p className="pd-muted">None. Right-click a key button and choose Expose to Forge… to add a number pin.</p>}
      {list.map((e) => (
        <div key={e.name} className="pd-forge-pin" style={{ display: 'grid', gridTemplateColumns: '1fr 56px 56px auto', gap: 4, alignItems: 'center', marginBottom: 4 }}>
          <input
            defaultValue={e.name}
            title={`${objectName(doc, e.target)} · ${propertyName(doc, `${e.target}|${e.path}`)}`}
            onBlur={(ev) => ev.target.value !== e.name && editExposed(e.name, { name: ev.target.value })}
          />
          <input placeholder="min" defaultValue={e.min ?? ''} title="Minimum (optional)" onBlur={(ev) => num(ev.target.value) !== e.min && editExposed(e.name, { min: num(ev.target.value) })} />
          <input placeholder="max" defaultValue={e.max ?? ''} title="Maximum (optional)" onBlur={(ev) => num(ev.target.value) !== e.max && editExposed(e.name, { max: num(ev.target.value) })} />
          <button title="Remove this pin" onClick={() => unexposeProperty(e.target, e.path)}>✕</button>
          <div className="pd-muted" style={{ gridColumn: '1 / -1', fontSize: 11 }}>{objectName(doc, e.target)} · {e.path}</div>
        </div>
      ))}
    </div>
  );
}

registerPanel({ id: 'forge', title: 'Forge', area: 'right', order: 90, component: ForgePanel, workspaces: ['draw', 'edit', 'animate', 'render'] });
