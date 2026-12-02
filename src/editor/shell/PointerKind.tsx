/**
 * Status strip: the input type of the last pointer (pen / mouse / touch), and a dismissible hint when
 * the brush is used with a mouse-type pointer (a Wacom tablet without Windows Ink reports as a mouse,
 * so there is no pressure or tilt).
 */
import { create } from 'zustand';
import { useEditor } from '../state/editorStore';

const DISMISS_KEY = 'pd.penHint.dismissed';

function dismissedThisSession(): boolean {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export const usePointerKind = create<{ type: string; hint: boolean; dismissed: boolean }>()(() => ({ type: '', hint: false, dismissed: dismissedThisSession() }));

if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      const st = usePointerKind.getState();
      const onCanvas = e.target instanceof Element && !!e.target.closest('.pd-viewport');
      const brush = useEditor.getState().toolId === 'brush';
      let hint = st.hint;
      if (e.pointerType === 'pen') hint = false;
      else if (e.pointerType === 'mouse' && onCanvas && brush && e.button === 0 && !st.dismissed) hint = true;
      if (st.type !== e.pointerType || hint !== st.hint) usePointerKind.setState({ type: e.pointerType, hint });
    },
    { capture: true },
  );
}

export function PointerKind() {
  const { type, hint } = usePointerKind();
  return (
    <>
      <span title="Input type of the last pointer (pen = tablet with pressure and tilt)">{type ? `Input ${type}` : 'Input –'}</span>
      {hint ? (
        <span className="pd-pen-hint" title="Wacom: Wacom Tablet Properties > Mapping > enable 'Use Windows Ink', then restart the browser">
          tablet not detected as a pen — enable Windows Ink in Wacom settings
          <button
            className="pd-pen-hint-x"
            title="Hide for this session"
            onClick={() => {
              try {
                sessionStorage.setItem(DISMISS_KEY, '1');
              } catch {
                /* storage blocked */
              }
              usePointerKind.setState({ hint: false, dismissed: true });
            }}
          >
            ✕
          </button>
        </span>
      ) : null}
    </>
  );
}
