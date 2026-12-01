/** Left tool strip: every registered tool for the current workspace. */
import { tools } from '../tools';
import { useEditor } from '../state/editorStore';

export function ToolStrip() {
  const toolId = useEditor((s) => s.toolId);
  const workspace = useEditor((s) => s.workspace);
  const setTool = useEditor((s) => s.setTool);
  return (
    <div className="pd-toolstrip">
      {tools
        .all()
        .filter((t) => !t.workspaces || t.workspaces.includes(workspace))
        .map((t) => (
          <button
            key={t.id}
            className={`pd-toolbtn ${t.id === toolId ? 'pd-toolbtn-active' : ''}`}
            title={t.shortcut ? `${t.label} (${t.shortcut})` : t.label}
            onClick={() => setTool(t.id)}
          >
            {t.icon}
          </button>
        ))}
    </div>
  );
}
