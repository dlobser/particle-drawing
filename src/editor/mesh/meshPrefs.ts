/**
 * Mesh preferences (editor state, localStorage like the other brush / pen prefs): what the pen does when
 * it slides off a model (a brush setting, spec "Silhouette behaviour").
 */
import { create } from 'zustand';
import type { SilhouetteMode } from '../../engine/scene/mesh/store';

const KEY = 'pd.mesh.v1';

interface MeshPrefs {
  silhouette: SilhouetteMode;
  /** Bumps when a model finished loading (panels re-render). */
  loads: number;
  set(p: Partial<Pick<MeshPrefs, 'silhouette'>>): void;
}

function load(): Partial<MeshPrefs> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<MeshPrefs>;
    return v.silhouette === 'stop' || v.silhouette === 'continue' || v.silhouette === 'behind' ? { silhouette: v.silhouette } : {};
  } catch {
    return {};
  }
}

export const useMeshPrefs = create<MeshPrefs>((set, get) => ({
  silhouette: 'continue',
  loads: 0,
  ...load(),
  set(p) {
    set(p);
    try {
      localStorage.setItem(KEY, JSON.stringify({ silhouette: get().silhouette }));
    } catch {
      /* private mode */
    }
  },
}));

export const SILHOUETTE_OPTIONS: [SilhouetteMode, string][] = [
  ['stop', 'Stop the stroke'],
  ['continue', 'Continue at the last depth'],
  ['behind', 'Drop to the surface behind'],
];
