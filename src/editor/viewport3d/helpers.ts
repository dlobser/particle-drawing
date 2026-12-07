/**
 * Working objects: everything the viewport draws that never renders (force and field gizmos, fluid
 * domains, symmetry axes, surface grids, camera frustums and locators, motion paths). One master
 * switch (View > Show working objects, Alt+G) and one switch per kind (motion paths keep their own
 * switch and also follow the master). View state, saved with the
 * browser, never in the document. Selection outlines, tool cursors and the resolution gate stay.
 */
import { create } from 'zustand';

export type HelperKind = 'forces' | 'symmetry' | 'surfaces' | 'cameras';

export const HELPER_KINDS: { kind: HelperKind; label: string }[] = [
  { kind: 'forces', label: 'forces, fields and fluid' },
  { kind: 'symmetry', label: 'symmetry axes' },
  { kind: 'surfaces', label: 'surface grids' },
  { kind: 'cameras', label: 'cameras and locators' },
];

export interface HelpersState {
  all: boolean;
  kinds: Record<HelperKind, boolean>;
}

const KEY = 'pd.helpers.v1';
const allOn = (): Record<HelperKind, boolean> => ({ forces: true, symmetry: true, surfaces: true, cameras: true });

function load(): HelpersState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<HelpersState> | null;
    return { all: s?.all !== false, kinds: { ...allOn(), ...(s?.kinds ?? {}) } };
  } catch {
    return { all: true, kinds: allOn() };
  }
}

export const useHelpers = create<HelpersState>()(() => load());

useHelpers.subscribe((s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage blocked */
  }
});

/** Whether working objects of this kind are drawn now. */
export const helperShown = (kind: HelperKind): boolean => {
  const s = useHelpers.getState();
  return s.all && s.kinds[kind];
};

/** Master switch state (motion paths follow it too). */
export const helpersOn = (): boolean => useHelpers.getState().all;

/** Master switch. Turning it on with every kind off turns every kind on (never a switch that shows nothing). */
export function toggleHelpers(): boolean {
  const s = useHelpers.getState();
  const all = !s.all;
  const none = !Object.values(s.kinds).some(Boolean);
  useHelpers.setState({ all, kinds: all && none ? allOn() : s.kinds });
  return all;
}

/** One kind. While the master switch is off, this turns it on showing only this kind. */
export function toggleHelperKind(kind: HelperKind): boolean {
  const s = useHelpers.getState();
  if (!s.all) {
    useHelpers.setState({ all: true, kinds: { forces: false, symmetry: false, surfaces: false, cameras: false, [kind]: true } });
    return true;
  }
  const on = !s.kinds[kind];
  useHelpers.setState({ kinds: { ...s.kinds, [kind]: on } });
  return on;
}
