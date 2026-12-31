/**
 * The editor shell: menu bar with workspace tabs, left tool strip (+ left dock), viewport, right
 * tabbed panel column, bottom tabbed area, status strip. Panels/tools/actions come from registries.
 */
import { useEffect } from 'react';
import '../actions';
import '../panels';
import '../tools';
import '../../io';
import { DockArea } from '../shell/DockArea';
import { MenuBar } from '../shell/MenuBar';
import { StatusStrip } from '../shell/StatusStrip';
import { ToolStrip } from '../shell/ToolStrip';
import { ViewportLayout } from '../viewport3d/ViewportLayout';
import { useEditor } from '../state/editorStore';
import { installKeyboard } from './keyboard';
import { installTooltips } from '../shell/tooltips';
import { KeymapEditor } from './KeymapEditor';
import { startSession } from './startup';

export function App() {
  const hidden = useEditor((s) => s.panelsHidden);
  useEffect(() => installKeyboard(), []);
  useEffect(() => installTooltips(), []);
  useEffect(() => {
    void startSession();
  }, []);
  return (
    <div className="pd-app">
      <MenuBar />
      <div className="pd-main">
        {hidden ? null : <ToolStrip />}
        {hidden ? null : <DockArea area="left" />}
        <div className="pd-center">
          <ViewportLayout />
          {hidden ? null : <DockArea area="bottom" />}
        </div>
        {hidden ? null : <DockArea area="right" />}
      </div>
      <StatusStrip />
      <KeymapEditor />
    </div>
  );
}
