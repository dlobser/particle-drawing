/** Left tool strip: every registered tool for the current workspace. */
import { tools } from '../tools';
import { useEditor } from '../state/editorStore';
import { toolShortcut, useKeymap } from '../app/keymap';
import { shownNow, useSimpleMode } from '../simple/simpleMode';

export function ToolStrip() {
  const toolId = useEditor((s) => s.toolId);
  const workspace = useEditor((s) => s.workspace);
  const setTool = useEditor((s) => s.setTool);
  useKeymap((s) => s.overrides);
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
            title={toolShortcut(t, workspace) ? `${t.label} (${toolShortcut(t, workspace)})` : t.label}
            onClick={() => setTool(t.id)}
          >
            {t.icon}
          </button>
        ))}
    </div>
  );
}
