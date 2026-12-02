/**
 * Inspector support for drivers, used by PropertyList rows:
 *  - `expressionProps(target, path)`: `= formula` typing in number fields (NumberField props).
 *  - `linkLabelProps(target, path, label)`: drag one property label onto another to make a Link
 *    (the dropped-on property follows the dragged one); dropping an audio signal lane label from the
 *    Audio tab adds an Audio driver.
 *  - `<DriverRowNote>`: the plain-words error under a driven field, and its driven value.
 */
import { useState } from 'react';
import type { Id } from '../../core';
import { drivenValueAt, isDriven } from '../../core/drivers';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import './drivers.css';
import { addDriver, expressionOf, linkProperties, setExpression } from './ops';

const LINK_MIME = 'text/x-pd-property';
const SIGNAL_MIME = 'text/x-pd-audio-signal';

export function expressionProps(target: Id, path: string): { expression?: string; onExpression(text: string): void } {
  return { expression: expressionOf(docStore.doc, target, path), onExpression: (text) => setExpression(target, path, text) };
}

function useLinkLabel(target: Id, path: string, enabled: boolean) {
  const [over, setOver] = useState(false);
  if (!enabled) return { props: {}, over: false };
  const accepts = (e: React.DragEvent) => e.dataTransfer.types.includes(LINK_MIME) || e.dataTransfer.types.includes(SIGNAL_MIME);
  return {
    over,
    props: {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.dataTransfer.setData(LINK_MIME, JSON.stringify({ target, path }));
        e.dataTransfer.effectAllowed = 'link';
      },
      onDragOver: (e: React.DragEvent) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'link';
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        const sig = e.dataTransfer.getData(SIGNAL_MIME);
        const src = e.dataTransfer.getData(LINK_MIME);
        if (!sig && !src) return;
        e.preventDefault();
        try {
          if (sig) {
            const s = JSON.parse(sig) as { track: Id; signal: string };
            addDriver(target, path, 'audio', { track: s.track, signal: s.signal });
          } else {
            const s = JSON.parse(src) as { target: Id; path: string };
            linkProperties(s, { target, path });
          }
        } catch {
          /* not ours */
        }
      },
      title: 'Drag onto another property to make it follow this one (Link driver)',
    },
  };
}

/** Error (and driven value) under a driven field. Renders nothing for undriven properties. */
export function DriverRowNote({ target, path }: { target: Id; path: string }) {
  const frame = useEditor((s) => s.frame);
  useEditor((s) => s.revision);
  const doc = docStore.doc;
  if (!isDriven(doc, target, path)) return null;
  const r = drivenValueAt(doc, target, path, frame);
  if (r.error) return <div className="pd-drv-error">{r.error} (using the base value)</div>;
  if (typeof r.value === 'number') return <div className="pd-drv-error" style={{ color: '#c9a0ff' }}>driven → {Math.round(r.value * 1000) / 1000}</div>;
  return null;
}

/** A property row label that can be dragged onto another (Link) and accepts drops. */
export function PropLabel({ target, path, linkable, title, children }: { target: Id; path: string; linkable: boolean; title?: string; children: React.ReactNode }) {
  const { props, over } = useLinkLabel(target, path, linkable);
  return (
    <label className={`pd-label ${over ? 'pd-link-over' : ''}`} {...props} title={linkable ? `${title ?? path}. Drag onto another property to link it to this one` : title}>
      {children}
    </label>
  );
}
