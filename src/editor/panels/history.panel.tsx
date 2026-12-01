/** Undo history: steps by name; click one to go back to it. */
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerPanel } from './registry';

function HistoryPanel() {
  useEditor((s) => s.revision);
  const done = docStore.history.entries;
  const undone = docStore.history.redoEntries;
  return (
    <div className="pd-history">
      <button className="pd-history-item" onClick={() => { while (docStore.history.canUndo) docStore.undo(); }}>
        (start)
      </button>
      {done.map((e, i) => (
        <button
          key={i}
          className={`pd-history-item ${i === done.length - 1 ? 'pd-current' : ''}`}
          onClick={() => {
            for (let k = done.length - 1; k > i; k--) docStore.undo();
          }}
        >
          {e.label}
        </button>
      ))}
      {[...undone].reverse().map((e, i) => (
        <button
          key={`r${i}`}
          className="pd-history-item pd-undone"
          onClick={() => {
            for (let k = 0; k <= i; k++) docStore.redo();
          }}
        >
          {e.label}
        </button>
      ))}
    </div>
  );
}

registerPanel({ id: 'history', title: 'History', area: 'bottom', order: 90, component: HistoryPanel });
