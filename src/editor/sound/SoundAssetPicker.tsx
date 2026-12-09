/**
 * "My sound" picker of a sound style: the document's sound assets plus "Import sound…" (adds an
 * asset, no timeline audio track). `prompt` highlights it (a preset that plays a sound needs one).
 */
import type { Id } from '../../core';
import { editProperty } from '../state/edit';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { importSoundAsset, prepareSoundAsset } from './soundAssets';
import { soundAssetsOf } from './soundStyleOps';

export function SoundAssetPicker(p: { target: Id; prefix: string; value: string; prompt?: boolean; onPicked?(): void }) {
  useEditor((s) => s.revision);
  const assets = soundAssetsOf(docStore.doc);
  const missing = p.value && !assets.some((a) => a.id === p.value);
  const full = `${p.prefix}asset`;
  const choose = (id: string) => {
    editProperty(p.target, full, id, 'commit', 'Choose sound');
    prepareSoundAsset(docStore.doc.assets.find((a) => a.id === id));
    if (id) p.onPicked?.();
  };
  return (
    <>
      <div className={`pd-row ${p.prompt ? 'pds-prompt' : ''}`}>
        <label className="pd-label" title="A sound file in this project, played in small grains along each line">
          Sound file
        </label>
        <div className="pd-value pds-asset">
          <select className="pd-select" value={p.value} onChange={(e) => choose(e.target.value)} title="Sounds imported into this project">
            <option value="">{assets.length ? '(choose a sound)' : '(no sounds yet)'}</option>
            {missing ? (
              <option value={p.value} disabled>
                (missing sound)
              </option>
            ) : null}
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name ?? a.id}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="pd-btn pd-small"
            title="Import a sound file (WAV, MP3, OGG…) for this style. It is kept in the project but not put on the audio timeline."
            onClick={() => void importSoundAsset({ target: p.target, path: full }).then((id) => id && p.onPicked?.())}
          >
            Import sound…
          </button>
        </div>
        <span className="pd-key-spacer" />
      </div>
      {p.prompt ? <p className="pds-note pds-note-strong">This preset plays a sound file: choose one above or import one.</p> : null}
    </>
  );
}
