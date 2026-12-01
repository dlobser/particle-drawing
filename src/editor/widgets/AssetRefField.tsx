/** Choose a built-in option or an image asset; "Load PNG…" adds a new asset (inline data URL). */
import { addItem, newId, type Asset } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';

export function AssetRefField(p: { value: string; options?: { value: string; label: string }[]; onChange(v: string): void }) {
  useEditor((s) => s.revision);
  const assets = docStore.doc.assets.filter((a) => a.mime?.startsWith('image/') || a.dataUrl?.startsWith('data:image/'));
  return (
    <select
      className="pd-select"
      value={p.value}
      onChange={(e) => {
        if (e.target.value === '__load__') {
          void loadImageAsset().then((a) => {
            if (!a) return;
            docStore.beginGesture('Load sprite');
            docStore.execute(addItem('assets', a));
            p.onChange(a.id);
            docStore.endGesture();
          });
          return;
        }
        p.onChange(e.target.value);
      }}
    >
      {p.options?.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      {assets.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name ?? a.id}
        </option>
      ))}
      <option value="__load__">Load PNG…</option>
    </select>
  );
}

function loadImageAsset(): Promise<Asset | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/webp,image/jpeg';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const r = new FileReader();
      r.onload = () => resolve({ id: newId('a'), name: f.name, mime: f.type, file: `assets/${f.name}`, dataUrl: String(r.result) });
      r.onerror = () => resolve(null);
      r.readAsDataURL(f);
    };
    input.click();
  });
}
