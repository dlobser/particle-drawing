/**
 * Key button beside every keyable inspector field. Empty = unkeyed, filled = key on this frame,
 * outlined = animated between keys, tinted = changed but not keyed, ƒ = driven (drivers sit on top
 * of keys). Click keys the shown value; Shift-click removes the key on this frame; right-click (or
 * Alt-click) opens the driver menu: add driver, edit, disable, bake to keys, remove.
 */
import { useState } from 'react';
import type { Id, PropertyDef } from '../../core';
import { isDriven } from '../../core/drivers';
import './keys.css';
import { DriverMenu } from '../drivers/DriverMenu';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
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
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const st = keyState(target, path, def, frame);
  const driven = isDriven(docStore.doc, target, path);
  const tip = `${driven ? 'Driven (right-click: drivers). ' : ''}${TIP[st]} (frame ${frame}). Right-click: drivers`;
  return (
    <>
      <button
        className={`pd-key pd-key-${st} ${st !== 'none' ? 'pd-key-on' : ''} ${driven ? 'pd-key-driven' : ''}`}
        title={tip}
        onClick={(e) => {
          if (e.altKey) return setMenu({ x: e.clientX, y: e.clientY });
          if (e.shiftKey) unkeyProperty(target, path, def);
          else keyProperty(target, path, def, base);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        {driven ? 'ƒ' : GLYPH[st]}
      </button>
      {menu ? <DriverMenu x={menu.x} y={menu.y} target={target} path={path} label={def?.label} onClose={() => setMenu(null)} /> : null}
    </>
  );
}
