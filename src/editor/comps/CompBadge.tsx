/** Status strip: which comp is open (only when the project has more than one); click goes back to the parent comp when there is one. */
import { listComps } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { compName, goBack } from './ops';
import { useCompsUi } from './state';

export function CompBadge() {
  useEditor((s) => s.revision);
  const trail = useCompsUi((s) => s.trail);
  const d = docStore.doc;
  if (listComps(d).length < 2) return null;
  const main = d.openComp === d.mainComp;
  return (
    <span
      title={trail.length ? `Open comp. Click: back to "${compName(trail[trail.length - 1].compId)}"` : `Open comp${main ? ' (main comp)' : ''}`}
      style={{ cursor: trail.length ? 'pointer' : 'default' }}
      onClick={() => trail.length && goBack()}
    >
      {trail.length ? '‹ ' : ''}Comp {compName(d.openComp)}
      {main ? ' ★' : ''}
    </span>
  );
}
