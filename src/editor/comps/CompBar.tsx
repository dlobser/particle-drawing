/**
 * Comp tabs and breadcrumb on the Timeline's tab row: one tab per comp (click to open it), and when the open
 * comp was entered by double-clicking a clip, the way back ("‹ Main › Walk cycle": click a parent, or Back,
 * to return to the frame where that clip shows). Hidden while the project has a single comp and no trail.
 */
import { listComps } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { compName, goBack, goBackTo, openComp } from './ops';
import { useCompsUi } from './state';
import './comps.css';

export function CompBar() {
  useEditor((s) => s.revision);
  const trail = useCompsUi((s) => s.trail);
  const comps = listComps(docStore.doc);
  if (comps.length < 2 && !trail.length) return null;
  return (
    <div className="pdc-bar">
      {trail.length ? (
        <span className="pdc-crumb" title="You opened this comp from a clip: go back to where that clip shows">
          <button onClick={goBack} title="Back to the parent comp, at the frame where this clip shows">‹ Back</button>
          {trail.map((t, i) => (
            <span key={`${t.compId}${i}`}>
              <button onClick={() => goBackTo(i)}>{compName(t.compId)}</button>›
            </span>
          ))}
          <strong style={{ color: 'var(--pd-text)', padding: '0 4px' }}>{compName(docStore.doc.openComp)}</strong>
          <span className="pdc-sep" />
        </span>
      ) : null}
      {comps.map((c) => (
        <button
          key={c.id}
          className={`pdc-tab ${c.open ? 'pdc-tab-open' : ''}`}
          title={`${c.name}${c.main ? ' (main comp)' : ''}${c.open ? ' (open)' : ': click to open'}`}
          onClick={() => !c.open && openComp(c.id)}
        >
          {c.main ? '★ ' : ''}
          {c.name}
        </button>
      ))}
    </div>
  );
}
