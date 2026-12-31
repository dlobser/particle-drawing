/** Left tool strip: every registered tool for the current workspace. */
import { tools } from '../tools';
import { useEditor } from '../state/editorStore';
import { tip } from './tip';
import { shownNow, useSimpleMode } from '../simple/simpleMode';

export function ToolStrip() {
  const toolId = useEditor((s) => s.toolId);
  const workspace = useEditor((s) => s.workspace);
  const setTool = useEditor((s) => s.setTool);
  const simple = useSimpleMode();
  return (
    <div className="pd-toolstrip">
      {tools
        .all()
        .filter((t) => (!t.workspaces || t.workspaces.includes(workspace)) && shownNow(t, simple))
        .map((t) => (
          <button
            key={t.id}
            className={`pd-toolbtn ${t.id === toolId ? 'pd-toolbtn-active' : ''}`}
            title={tip(t.label, `tool:${t.id}`)}
            onClick={() => setTool(t.id)}
          >
            {t.icon}
          </button>
        ))}
    </div>
  );
}
