/**
 * Key button beside every keyable inspector field. Empty = unkeyed, filled = key on this frame,
 * outlined = animated between keys, tinted = changed but not keyed. Click keys the shown value;
 * Shift-click removes the key on this frame.
 */
import type { Id, PropertyDef } from '../../core';
import './keys.css';
import { useEditor } from '../state/editorStore';
import { keyProperty, keyState, unkeyProperty } from './keying';
import { useKeys } from './keyStore';

const GLYPH = { none: '◇', key: '◆', animated: '◈', changed: '◆' } as const;
const TIP = {
  none: 'Not animated: click to set a key',
  key: 'Key on this frame (Shift-click removes it)',
  animated: 'Animated, between keys: click to key the current value',
  changed: 'Changed but not keyed: click to key, or change frame to discard',
} as const;

export function KeyButton({ target, path, def, base }: { target: Id; path: string; def?: PropertyDef; base: unknown }) {
  useEditor((s) => s.revision);
  useKeys((s) => s.pending);
  const frame = useEditor((s) => s.frame);
  const st = keyState(target, path, def, frame);
  return (
    <button
      className={`pd-key pd-key-${st} ${st !== 'none' ? 'pd-key-on' : ''}`}
      title={`${TIP[st]} (frame ${frame})`}
      onClick={(e) => (e.shiftKey ? unkeyProperty(target, path, def) : keyProperty(target, path, def, base))}
    >
      {GLYPH[st]}
    </button>
  );
}
